# FridgeGuard (Kelompok 7)

Sistem IoT untuk memantau suhu, kelembapan, dan pintu kulkas secara real-time, lengkap dengan
**notifikasi ke HP/laptop kalau pintu kulkas lupa ditutup**, walaupun dashboard-nya tidak sedang dibuka.
Tugas mata kuliah Embedded System.

- Dashboard: https://ivanchristian126.github.io/fridge-guard/ (GitHub Pages; versi Azure menyusul)
- Sensor: DHT22 (suhu & kelembapan) + magnetic switch (pintu)
- Aktuator: LED kuning + LED biru bawaan ESP32
- Komunikasi: MQTT lewat broker publik HiveMQ (`broker.hivemq.com`)

## Mau ngapain? Baca ini

| Saya mau... | Baca |
|---|---|
| Dapat notifikasi pintu kulkas di HP/laptop | [docs/panduan-pengguna.md](docs/panduan-pengguna.md) |
| Menyalakan server notifikasi (notifier) di laptop | [notifier/README.md](notifier/README.md) |
| Deploy dashboard + notifier ke Azure | [docs/deploy-azure.md](docs/deploy-azure.md) |
| Merakit alat & upload program ke ESP32 | [firmware/README.md](firmware/README.md) |
| Paham cara kerja sistemnya | bagian [Cara kerja](#cara-kerja) di bawah |

## Fitur

- Status pintu (terbuka/tertutup) + durasi terbuka, suhu, dan kelembapan secara real-time
- Grafik suhu & kelembapan 5 menit terakhir, zona suhu ideal 25-35 °C
- Riwayat buka-tutup pintu dan statistik harian (tersimpan di browser, tanpa database)
- Peringatan kalau pintu terbuka terlalu lama: LED di alat berkedip, banner di dashboard
- Peringatan kalau suhu di sekitar kulkas turun terus padahal pintu tertutup (kemungkinan udara dingin
  bocor): LED biru di alat berkedip pelan, banner kuning di dashboard, dan notifikasi push
- **Notifikasi push**: peringatan masuk ke HP/laptop walaupun tab dashboard ditutup, diulang tiap
  10 detik sampai pintu ditutup
- Bisa dipasang seperti aplikasi ("Add to Home Screen") di HP
- Mode demo/simulasi saat alat sedang mati

## Struktur folder

```
fridge-guard/
├── dashboard/                  Website dashboard (dideploy ke GitHub Pages & Azure Static Web Apps)
│   ├── index.html              Halaman dashboard (HTML + CSS + JavaScript dalam satu file)
│   ├── sw.js                   Service worker: menampilkan notifikasi walau tab ditutup
│   ├── manifest.json           Supaya bisa "Add to Home Screen" (wajib untuk notifikasi di iPhone)
│   ├── icons/                  Ikon aplikasi & ikon kecil notifikasi
│   └── lib/                    Library MQTT.js (lisensi MIT)
├── notifier/                   Server pengirim notifikasi push (Node.js), harus jalan terus
│   ├── notifier.js             Programnya
│   ├── package.json            Daftar dependency
│   ├── windows/                Skrip Windows: jalan otomatis di background tanpa terminal
│   └── data/                   (dibuat otomatis, tidak di-commit) kunci rahasia, cadangan, log
├── firmware/
│   └── FridgeGuard_MQTT/       Program ESP32 untuk Arduino IDE (kirim data lewat MQTT)
├── docs/
│   ├── panduan-pengguna.md     Cara mengaktifkan notifikasi di Android, laptop, iPhone
│   └── deploy-azure.md         Langkah deploy ke Azure (dashboard + notifier)
└── .github/workflows/          Deploy otomatis tiap push ke GitHub
    ├── github-pages.yml        Dashboard ke GitHub Pages
    ├── azure-static-web-apps.yml   Dashboard ke Azure (aktif setelah token Azure dipasang)
    └── azure-notifier.yml      Notifier ke Azure App Service (aktif setelah publish profile dipasang)
```

## Cara kerja

```
ESP32 --(MQTT)--> broker.hivemq.com --(MQTT over WSS)--> Dashboard di browser
                         |
                         +--(MQTT)--> notifier --(Web Push)--> HP / laptop yang berlangganan
```

- **Dashboard tidak punya backend.** Browser pengunjung langsung subscribe ke broker, jadi website bisa
  dibuka kapan saja. Data muncul saat ESP32 menyala; kalau ESP32 mati, dashboard menampilkan "Alat: offline".
- **Data terakhir** disimpan broker (pesan retained dari ESP32), jadi siapa pun yang membuka dashboard
  langsung melihat pembacaan terakhir. **Riwayat & grafik** disimpan di browser masing-masing (localStorage).
- **Notifikasi push**: saat pengguna menekan "Aktifkan alert", browsernya berlangganan push dan alamat
  langganannya disimpan di broker (pesan retained `push/<id>`), jadi tetap tanpa database. Program
  `notifier/` memantau broker; saat ESP32 melapor alarm, notifier mengirim push lewat layanan push browser
  (Google, Mozilla, Apple, Microsoft) ke semua perangkat yang berlangganan.
- **Notifier boleh lebih dari satu** (misalnya di Azure dan di laptop). Hanya satu yang aktif mengirim
  (Azure diutamakan), yang lain jadi cadangan dan otomatis mengambil alih kalau yang aktif mati. Jadi
  notifikasi tidak dobel.

### Notifikasi yang dikirim

| Kejadian | Notifikasi |
|---|---|
| Pintu terbuka melewati batas (alarm ON dari ESP32) | "Pintu kulkas lupa ditutup!" |
| Pintu masih terbuka | "Pintu kulkas MASIH terbuka!" tiap 10 detik sampai pintu ditutup (sengaja menumpuk supaya tidak diabaikan) |
| Pintu ditutup setelah ada peringatan | "Pintu kulkas sudah ditutup" (semua tumpukan peringatan otomatis dihapus) |
| Suhu turun terus padahal pintu tertutup (suhu_alarm ON dari ESP32) | "Suhu kulkas turun terus!" |
| Suhu naik lagi (suhu_alarm OFF) | "Suhu kulkas kembali normal" |
| ESP32 putus / nyala lagi | "FridgeGuard offline" / "FridgeGuard online lagi" |

Batas waktu peringatan mengikuti `BATAS_PINTU_TERBUKA` di firmware (sekarang 5 detik, cocok untuk demo).

### Topik MQTT

Semua topik diawali `fridgeguard/kel-7` (harus sama di firmware, dashboard, dan notifier).

| Topik | Isi | Dikirim oleh | Retained |
|---|---|---|---|
| `.../data` | JSON tiap 1 detik: `suhu`, `lembap`, `pintu`, `alarm`, `suhu_turun`, `turun_dari`, `buka_detik`, `uptime`, `ts` | ESP32 | Ya |
| `.../pintu` | `TERBUKA` / `TERTUTUP` saat berubah | ESP32 | Ya |
| `.../alarm` | `ON` / `OFF` saat berubah | ESP32 | Ya |
| `.../suhu_alarm` | `ON` / `OFF` saat peringatan suhu turun terus berubah | ESP32 | Ya |
| `.../status` | `online` / `offline` (offline otomatis lewat Last Will) | ESP32 | Ya |
| `.../notifier/<id>` | JSON status notifier: `status`, `prioritas`, `vapid` (kunci publik push) | Notifier | Ya |
| `.../push/<id>` | Langganan push satu browser. Pesan kosong = berhenti berlangganan | Dashboard | Ya |
| `.../push-tes` | Permintaan "Tes push dari server" untuk satu perangkat | Dashboard | Tidak |

## Catatan keamanan

Broker HiveMQ publik bisa dibaca dan ditulis siapa saja, dan dashboard bisa dibuka siapa saja. Untuk tugas
kuliah ini tidak masalah, tapi jangan kirim data sensitif. Notifier hanya mau mengirim ke layanan push resmi
browser dan isi push-nya terenkripsi. File `notifier/data/vapid.json` berisi kunci rahasia: sudah masuk
`.gitignore`, jangan di-commit.
