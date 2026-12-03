# FridgeGuard (Kelompok 7)

Sistem IoT untuk memantau suhu, kelembapan, dan pintu kulkas secara real-time. Tugas mata kuliah Embedded System.

- Sensor: DHT22 (suhu & kelembapan) + magnetic switch (pintu terbuka/tertutup)
- Aktuator: LED kuning (D19) + LED biru bawaan ESP32 (D2)
- Mikrokontroler: ESP32
- Komunikasi: MQTT lewat broker publik HiveMQ (`broker.hivemq.com`)
- Dashboard: halaman web statis (HTML + JavaScript), di-hosting di Azure Static Web Apps
- Notifikasi push: program kecil `notifier/` (Node.js) yang mengirim notifikasi ke HP/laptop saat pintu kulkas lupa ditutup, **walaupun tab dashboard sudah ditutup**

## Alur data

```
ESP32 --(MQTT, port 1883)--> broker.hivemq.com --(MQTT over WSS, port 8884)--> Dashboard web (browser)
                                    |
                                    +--(MQTT)--> notifier/ --(Web Push)--> notifikasi di HP/laptop
```

Dashboard tidak punya backend. Browser pengunjung langsung subscribe ke broker, jadi website tetap bisa dibuka kapan saja. Data muncul saat ESP32 menyala; kalau ESP32 mati, dashboard menampilkan "Alat: offline".

Data tanpa database:

- **Data terakhir** disimpan oleh broker (pesan retained dari ESP32). Siapa pun yang membuka dashboard langsung melihat pembacaan terakhir beserta jamnya, walaupun ESP32 sedang mati.
- **Log** (riwayat pintu, 20 data sensor terakhir, grafik 5 menit, jumlah pintu dibuka) disimpan di browser (localStorage), jadi tidak hilang saat halaman di-refresh. Tombol "Hapus riwayat" mengosongkannya.
- **Alert**: klik "Aktifkan alert" di pojok kanan atas untuk dapat notifikasi saat pintu dibuka/ditutup, ada peringatan, atau alat offline. Selama program `notifier/` jalan, peringatan pintu lupa ditutup dan alat offline **tetap masuk walaupun dashboard ditutup** (lihat bagian [Notifikasi push](#notifikasi-push-tetap-masuk-walaupun-dashboard-ditutup)).

## Struktur folder

```
dashboard/                         Website dashboard (yang di-deploy ke Azure)
  index.html
  mqtt.min.js                      Library MQTT.js (lisensi MIT, lihat mqtt-LICENSE.md)
  sw.js                            Service worker: menampilkan notifikasi push walau tab ditutup
  manifest.json, icon-*.png,       Supaya bisa "Add to Home Screen" (wajib untuk push di iPhone)
  badge-96.png
notifier/                          Pengirim notifikasi push (Node.js), harus jalan terus
  notifier.js, package.json
firmware/
  FridgeGuard_PIO/                 Versi PlatformIO (VS Code): simulasi Wokwi + upload ke alat asli
    platformio.ini, src/main.cpp,  (cara pakai lengkap: firmware/FridgeGuard_PIO/README.md)
    diagram.json, wokwi.toml
  FridgeGuard_MQTT/                Versi online untuk Arduino IDE: kirim data ke dashboard lewat MQTT
    FridgeGuard_MQTT.ino
    src/PubSubClient/              Library PubSubClient 2.8 (sudah dibundel)
  Arduino_buat_kulkas/             Versi offline (tanpa WiFi)
    Arduino_buat_kulkas.ino
.github/workflows/
  github-pages.yml                 Deploy otomatis dashboard ke GitHub Pages tiap push (gratis, tanpa secret)
  azure-static-web-apps.yml        Deploy otomatis dashboard ke Azure tiap push (butuh token Azure)
```

## Topik MQTT

| Topik | Isi | Retained |
|---|---|---|
| `fridgeguard/kel-7/data` | JSON tiap 1 detik: `suhu`, `lembap`, `pintu`, `alarm`, `buka_detik`, `uptime`, `ts` (waktu kirim, detik sejak 1970, dari NTP) | Ya |
| `fridgeguard/kel-7/pintu` | `TERBUKA` / `TERTUTUP` saat berubah | Ya |
| `fridgeguard/kel-7/alarm` | `ON` / `OFF` saat berubah | Ya |
| `fridgeguard/kel-7/status` | `online` / `offline` (offline otomatis lewat Last Will) | Ya |
| `fridgeguard/kel-7/notifier` | JSON dari notifier: `status` (`online`/`offline`) + `vapid` (kunci publik untuk berlangganan push) | Ya |
| `fridgeguard/kel-7/push/<id>` | Langganan push satu browser (JSON dari dashboard). Pesan kosong = berhenti berlangganan | Ya |

## Rangkaian

| Komponen | Pin ESP32 |
|---|---|
| DHT22 (modul `+ out -`) | `+` ke 3V3, `-` ke GND, `out` ke D4 |
| Magnetic switch | kabel 1 ke D18, kabel 2 ke GND |
| LED kuning | D19 ke resistor 220 ohm ke kaki panjang LED, kaki pendek ke GND |
| LED biru | bawaan board (D2) |

Perilaku LED: pintu tertutup = semua mati; pintu terbuka sampai 5 detik = LED kuning nyala; pintu terbuka lebih dari 5 detik = LED kuning + biru kedip (peringatan).

## Upload firmware ke ESP32

Cara yang disarankan: pakai project PlatformIO di `firmware/FridgeGuard_PIO` (bisa simulasi Wokwi dan upload ke alat asli dari VS Code). Langkahnya ada di [firmware/FridgeGuard_PIO/README.md](firmware/FridgeGuard_PIO/README.md).

Kalau mau pakai Arduino IDE:

1. Buka `firmware/FridgeGuard_MQTT/FridgeGuard_MQTT.ino` di Arduino IDE.
2. Install library "DHT sensor library" dan "Adafruit Unified Sensor" (Adafruit) dari Library Manager. PubSubClient sudah ikut di folder `src/`.
3. Isi `WIFI_SSID` dan `WIFI_PASS` di bagian atas file (ESP32 hanya bisa WiFi 2.4 GHz, paling aman pakai hotspot HP). Jangan commit password asli ke GitHub.
4. Pilih board "ESP32 Dev Module", upload, lalu buka Serial Monitor 115200. Tunggu tulisan `[MQTT] Konek ke broker... OK`.

## Deploy ke GitHub Pages (cara paling gampang)

Dashboard di-deploy otomatis oleh GitHub Actions (`.github/workflows/github-pages.yml`) setiap ada
perubahan di folder `dashboard/`. **Tidak butuh secret atau akun Azure.**

Setup sekali saja. **Langkah 1 wajib dilakukan yang punya akses admin repo** dan tidak bisa
digantikan workflow: menyalakan Pages pertama kali butuh izin admin, sedangkan `GITHUB_TOKEN`
milik Actions cuma punya izin `pages: write`. (Workflow sudah memakai `enablement: true`, tapi itu
hanya menolong di repo yang mengizinkan; di repo ini tetap harus manual dulu.)

1. Buka repo di GitHub: **Settings > Pages**. Bagian **Build and deployment > Source**, pilih
   **GitHub Actions**, lalu simpan.
2. Buka tab **Actions**, pilih workflow "Deploy dashboard ke GitHub Pages", klik **Run workflow**.
3. Kalau sudah hijau, link website muncul di ringkasan run itu dan di **Settings > Pages**
   (formatnya `https://ivanchristian126.github.io/fridge-guard/`).

Selama langkah 1 belum dilakukan, workflow akan gagal di step "Siapkan GitHub Pages". Itu memang
penyebabnya, bukan error di file workflow-nya.

Setelah itu, setiap push yang mengubah isi `dashboard/` akan otomatis ter-deploy ulang.

### Apakah dashboard di GitHub Pages tetap dapat data dari ESP32?

Ya. GitHub Pages hanya bertugas mengirim file statis (`index.html` + `mqtt.min.js`) ke browser
pengunjung. Pengambilan data tidak lewat GitHub sama sekali: begitu halaman terbuka, **browser
pengunjung sendiri** yang konek ke broker dan subscribe ke topik.

```
ESP32 --(MQTT 1883)--> broker.hivemq.com <--(MQTT over WSS 8884)-- browser pengunjung
                                                                        ^
                            GitHub Pages --(kirim file statis via HTTPS)-+
```

Dua hal yang membuat ini jalan:

- Dashboard sudah memakai `wss://` (WebSocket terenkripsi), bukan `ws://`. GitHub Pages selalu
  HTTPS, dan browser memblokir koneksi `ws://` yang tidak terenkripsi dari halaman HTTPS.
- Topik di firmware dan dashboard sama persis (`fridgeguard/kel-7`), jadi data yang dipublish
  ESP32 langsung terbaca dashboard.

Catatan: broker HiveMQ publik itu terbuka tanpa password, dan situs GitHub Pages bisa dibuka siapa
saja. Untuk tugas kuliah tidak masalah, tapi jangan kirim data sensitif ke topik ini.

## Deploy ke Azure (Static Web Apps)

Alternatif kalau mau pakai Azure. Dashboard di-deploy otomatis oleh GitHub Actions
(`.github/workflows/azure-static-web-apps.yml`) setiap ada perubahan di folder `dashboard/`.
Workflow ini butuh deployment token dari Azure. Kalau cuma mau pakai GitHub Pages, workflow ini
boleh dibiarkan saja (akan gagal sampai secret-nya dipasang) atau filenya dihapus.

Yang punya akun Azure:

1. Azure Portal, buat resource **Static Web App**.
2. Plan type: **Free**. Region bebas.
3. Deployment source: pilih **Other** (bukan GitHub), supaya Azure tidak membuat workflow sendiri yang dobel dengan file di repo ini.
4. Setelah jadi, buka resource-nya, klik **Manage deployment token**, lalu salin token-nya dan kirim ke pemilik repo GitHub lewat jalur pribadi.

Yang punya repo GitHub:

1. Buka repo di GitHub: **Settings > Secrets and variables > Actions > New repository secret**.
2. Name: `AZURE_STATIC_WEB_APPS_API_TOKEN`, Secret: tempel token dari Azure, lalu simpan.
3. Buka tab **Actions**, pilih workflow "Deploy dashboard ke Azure Static Web Apps", klik **Run workflow**. (Kalau run pertama sempat gagal karena secret belum dipasang, itu normal; jalankan ulang setelah secret ada.)
4. Kalau sudah hijau, link website ada di halaman Overview resource Static Web App di Azure (formatnya `https://<nama-acak>.azurestaticapps.net`).

Setelah itu, setiap push yang mengubah isi `dashboard/` akan otomatis ter-deploy ulang.

## Membuka dashboard secara lokal

Double-click `dashboard/index.html` (butuh internet untuk konek ke broker). File `mqtt.min.js` harus tetap satu folder dengan `index.html`.
Notifikasi push tidak bisa dari file lokal; untuk itu buka lewat link website (HTTPS).

## Notifikasi push (tetap masuk walaupun dashboard ditutup)

Tanpa ini, alert hanya muncul selama tab dashboard terbuka. Dengan notifikasi push, HP/laptop tetap
dapat notifikasi sistem (seperti notif WhatsApp) walaupun tab dashboard sudah ditutup.

Notifikasi yang dikirim:

| Kejadian | Notifikasi |
|---|---|
| Pintu terbuka melewati batas (alarm ON dari ESP32) | "Pintu kulkas lupa ditutup!" (tidak hilang sendiri sampai diklik) |
| Pintu masih terbuka | "Pintu kulkas MASIH terbuka!" tiap 60 detik, maksimal 10 kali |
| Pintu ditutup setelah ada peringatan | "Pintu kulkas sudah ditutup" (menggantikan notif peringatan) |
| ESP32 putus / nyala lagi | "FridgeGuard offline" / "FridgeGuard online lagi" |

Batas waktu peringatan mengikuti `BATAS_PINTU_TERBUKA` di firmware ESP32 (sekarang 5 detik, cocok untuk
demo). Kalau dipakai beneran, naikkan misalnya ke 60 detik supaya tidak ada notif tiap ambil barang.

### Cara kerjanya

```
ESP32 --> broker --> notifier/ (jalan terus) --(Web Push)--> layanan push browser --> HP/laptop
                        ^                                    (Google/Mozilla/Apple/Microsoft)
dashboard --(langganan, retained)--+
```

1. Di dashboard, klik **Aktifkan alert**. Browser mendaftarkan `sw.js` (service worker) dan
   berlangganan push. Alamat langganannya dikirim ke broker sebagai pesan retained
   `fridgeguard/kel-7/push/<id>`, jadi **tetap tanpa database**.
2. `notifier/` subscribe ke broker yang sama. Saat ESP32 mengirim alarm, notifier mengirim push ke
   semua browser yang berlangganan.
3. Service worker di browser menampilkan notifikasinya walaupun tab dashboard sudah ditutup.
   Klik notifikasinya untuk membuka dashboard.

Status semuanya bisa dilihat di menu **Perangkat & Simulasi > Notifikasi push** di dashboard.

### Langkah 1: jalankan notifier

Butuh [Node.js](https://nodejs.org) versi 20 atau lebih baru (cek dengan `node -v`).

```
cd notifier
npm install
npm start
```

Kalau berhasil, muncul `Terhubung ke broker ...` dan `Memantau fridgeguard/kel-7/#`. Biarkan terminal
ini tetap terbuka: **notifikasi hanya terkirim selama notifier jalan**. Halaman status ada di
http://localhost:8080.

Saat pertama jalan, notifier membuat `notifier/vapid.json` berisi kunci pengirim push. File ini
**rahasia**, sudah masuk `.gitignore`, jangan di-commit. Kalau file ini hilang/diganti, browser yang
sudah berlangganan otomatis berlangganan ulang saat dashboard dibuka lagi.

Jalankan **satu notifier saja** (di laptop atau di server, jangan dua-duanya), supaya notif tidak dobel.

### Langkah 2: aktifkan di HP/laptop

Buka dashboard lewat link website (HTTPS), lalu klik **Aktifkan alert** dan izinkan notifikasi.
Kalau notifier sedang jalan, langsung masuk notif "Notifikasi FridgeGuard aktif" sebagai tanda berhasil.
Tombolnya berubah jadi **Alert + push aktif**.

- **Android** (Chrome/Edge/Samsung Internet): notif tetap masuk walaupun Chrome ditutup dan layar terkunci.
- **Laptop** (Chrome/Edge/Firefox): semua tab boleh ditutup, tapi browsernya harus masih jalan. Chrome/Edge
  di Windows biasanya tetap jalan di background (pengaturan "Continue running background apps").
- **iPhone/iPad** (iOS 16.4+): buka dashboard di Safari, tekan **Share > Add to Home Screen**, buka
  FridgeGuard dari ikon di Layar Utama, baru klik **Aktifkan alert**.

Untuk mematikan, klik tombolnya lagi (langganan perangkat itu dihapus dari broker).

### Supaya notifier jalan 24 jam (opsional, Azure App Service)

Notifier di laptop cukup untuk demo, tapi mati saat laptop dimatikan/sleep. Supaya jalan terus, deploy
folder `notifier/` ke Azure App Service:

1. Azure Portal, **Create a resource > Web App**. Publish: **Code**, Runtime stack: **Node 22 LTS**
   (atau lebih baru), OS: **Linux**, Region: **Southeast Asia**.
2. Pricing plan pilih **Basic B1** atau lebih tinggi. Plan **Free F1 tidak cocok**: app dimatikan otomatis
   setelah sekitar 20 menit tanpa request, jadi notifier ikut mati. Fitur "Always On" baru ada mulai Basic.
3. Setelah jadi, buka **Settings > Environment variables** (App settings), tambahkan:
   - `VAPID_PUBLIC_KEY` dan `VAPID_PRIVATE_KEY`: salin dari `notifier/vapid.json` di laptop
     (supaya langganan yang sudah ada tetap berlaku)
   - `DATA_DIR` = `/home/data`
   - `SCM_DO_BUILD_DURING_DEPLOYMENT` = `true` (supaya Azure menjalankan `npm install`)
4. **Settings > Configuration > General settings**: nyalakan **Always On**, simpan.
5. Deploy: di VS Code install extension **Azure App Service**, klik kanan folder `notifier`,
   pilih **Deploy to Web App...**, pilih app tadi.
6. Buka `https://<nama-app>.azurewebsites.net`. Kalau muncul JSON dengan `"broker": "terhubung"`,
   notifier sudah jalan. Matikan notifier di laptop.

### Pengaturan notifier (environment variable, semuanya opsional)

| Nama | Default | Fungsi |
|---|---|---|
| `BROKER_URL` | `wss://broker.hivemq.com:8884/mqtt` | Alamat broker |
| `TOPIK` | `fridgeguard/kel-7` | Harus sama dengan ESP32 & dashboard |
| `PENGINGAT_DETIK` | `60` | Jarak antar pengingat selama pintu masih terbuka (`0` = tanpa pengingat) |
| `MAKS_PENGINGAT` | `10` | Jumlah maksimal pengingat per kejadian |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | dari `vapid.json` | Kunci pengirim push |
| `DATA_DIR` | folder `notifier/` | Tempat `vapid.json` & `langganan.json` (cadangan daftar langganan) |
| `PORT` | `8080` | Port halaman status |

### Kalau notif tidak masuk

- Menu **Perangkat > Notifikasi push** di dashboard menunjukkan masalahnya: server notifier offline,
  notifikasi diblokir browser, belum dipasang di Layar Utama (iPhone), atau dibuka dari file lokal.
- Notifikasi diblokir: klik ikon gembok di samping alamat web > izinkan Notifications, lalu muat ulang.
- Cek log notifier: harus ada `Push "..." terkirim ke 1/1 perangkat` saat alarm.
- Windows: pastikan Focus assist / Do not disturb mati. Android: pastikan notifikasi Chrome tidak dimatikan.

Catatan keamanan: broker HiveMQ publik bisa dibaca dan ditulis siapa saja. Notifier hanya mau mengirim ke
layanan push resmi browser (Google, Mozilla, Apple, Microsoft) dan push dienkripsi, tapi untuk tugas
kuliah ini tetap jangan kirim data sensitif.
