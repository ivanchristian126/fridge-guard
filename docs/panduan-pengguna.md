# Panduan pengguna: dapat notifikasi pintu kulkas

Panduan ini untuk siapa saja yang mau dapat notifikasi FridgeGuard di HP atau laptop.
Tidak perlu install aplikasi apa pun, cukup lewat browser.

Dashboard: https://ivanchristian126.github.io/fridge-guard/

## Yang akan kamu dapat

- **"Pintu kulkas lupa ditutup!"** saat pintu terbuka terlalu lama
- **"Pintu kulkas MASIH terbuka!"** tiap 10 detik sampai pintunya ditutup
- **"Pintu kulkas sudah ditutup"** setelah pintu ditutup (semua peringatan sebelumnya otomatis hilang)
- **"FridgeGuard offline"** kalau alatnya putus dari internet

Notifikasi tetap masuk walaupun tab dashboard sudah ditutup.

## Cara mengaktifkan

### HP Android (Chrome, Edge, Samsung Internet)

1. Buka link dashboard di Chrome.
2. Tekan tombol **Aktifkan alert** di bagian atas.
3. Saat muncul pertanyaan izin notifikasi, pilih **Allow / Izinkan**.
4. Tunggu beberapa detik: masuk notifikasi **"Notifikasi FridgeGuard aktif"**. Selesai.

Setelah itu Chrome boleh ditutup dan HP boleh dikunci, notifikasi tetap masuk.
Opsional: menu Chrome (titik tiga) > **Add to Home screen** supaya FridgeGuard muncul seperti aplikasi.

### Laptop / PC (Chrome, Edge, Firefox)

1. Buka link dashboard.
2. Klik **Aktifkan alert** di kanan atas, lalu **Allow**.
3. Masuk notifikasi **"Notifikasi FridgeGuard aktif"** di pojok layar. Selesai.

Tab dashboard boleh ditutup, tapi **browsernya harus tetap jalan** (boleh di-minimize). Kalau browser ditutup
total, notifikasi baru masuk saat browser dibuka lagi. Di Chrome Windows bisa dibuat tetap jalan di belakang:
Settings > System > nyalakan **Continue running background apps when Google Chrome is closed**.

### iPhone / iPad (iOS 16.4 atau lebih baru)

Di iPhone, notifikasi dari website hanya bisa kalau website-nya dipasang di Layar Utama dulu (aturan Apple).

1. Buka link dashboard di **Safari** (bukan Chrome).
2. Tekan tombol **Share** (kotak dengan panah ke atas) > **Add to Home Screen** > **Add**.
3. Tutup Safari, lalu buka **FridgeGuard dari ikon di Layar Utama**.
4. Tekan **Aktifkan alert**, lalu **Allow**.
5. Masuk notifikasi **"Notifikasi FridgeGuard aktif"**. Selesai.

## Perlu diketahui

- Aktifkan di **setiap perangkat/browser** yang mau dapat notifikasi (HP dan laptop masing-masing).
- Notifikasi hanya terkirim selama **server notifier** sedang jalan. Statusnya terlihat di menu
  **Perangkat & Simulasi > Notifikasi push > Server notifier** (harus "Online").
- Untuk berhenti: tekan tombol **Alert + push aktif** sekali lagi.

## Notifikasi tidak muncul?

Buka menu **Perangkat & Simulasi > Notifikasi push** di dashboard. Di sana ada status dan dua tombol tes:

- **Tes notifikasi di perangkat ini**: notifikasi langsung dari browser, tanpa server.
  Kalau ini tidak muncul, yang memblokir adalah pengaturan browser/HP/Windows (lihat di bawah).
- **Tes push dari server**: notifikasi lewat jalur lengkap (server notifier > layanan push > perangkat).
  Kalau tes pertama muncul tapi yang ini tidak, kabari tim (server notifier mungkin mati).

| Masalah | Solusi |
|---|---|
| "Notifikasi diblokir" | Klik ikon gembok/pengaturan di samping alamat web > Notifications > **Allow**, lalu muat ulang |
| Windows: tidak ada pop-up | **Settings > System > Notifications**: nyalakan Notifications dan Google Chrome/Edge, centang **Play a sound**, matikan **Do not disturb**. Notifikasi yang tertahan ada di **Win + N** |
| Android: tidak ada notifikasi | Settings > Apps > Chrome > Notifications: pastikan menyala. Matikan mode Jangan Ganggu |
| iPhone: tombol tidak berfungsi | Pastikan dibuka dari ikon di Layar Utama, bukan dari Safari biasa, dan iOS minimal 16.4 |
| "Tidak bisa dari file lokal" | Buka lewat link website (https://...), bukan dengan membuka file `index.html` |
| Server notifier "Offline" | Hubungi tim: notifier di laptop/Azure sedang mati |
