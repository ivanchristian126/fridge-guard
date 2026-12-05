# Notifier (server notifikasi push)

Program Node.js kecil yang mengirim notifikasi ke HP/laptop saat pintu kulkas lupa ditutup atau alat
offline. **Notifikasi hanya terkirim selama notifier ini jalan.** Pilih salah satu (atau dua-duanya):

| Cara | Cocok untuk | Panduan |
|---|---|---|
| Laptop, jalan otomatis di background | Sehari-hari & demo | [Jalan otomatis di Windows](#jalan-otomatis-di-windows-tanpa-terminal) |
| Laptop, lewat terminal | Coba-coba / lihat log langsung | [Jalankan lewat terminal](#jalankan-lewat-terminal) |
| Azure App Service | Jalan 24 jam tanpa laptop | [docs/deploy-azure.md](../docs/deploy-azure.md) bagian B |

Kalau notifier jalan di Azure **dan** di laptop sekaligus, yang di Azure otomatis jadi **aktif** dan yang di
laptop jadi **cadangan** (tidak mengirim apa-apa, jadi notif tidak dobel). Kalau yang di Azure mati, laptop
langsung mengambil alih.

Butuh [Node.js](https://nodejs.org) versi 20 atau lebih baru (pilih versi LTS). Cek dengan `node -v`.

## Jalan otomatis di Windows (tanpa terminal)

1. Tutup dulu terminal yang menjalankan `npm start` (kalau ada).
2. Double-click **`windows/pasang-otomatis.bat`**.

Selesai. Notifier jalan di background tanpa jendela terminal, dan otomatis jalan lagi setiap Windows
menyala. Kalau berhasil, browser membuka halaman status http://localhost:8765.

- **Matikan** (dan berhenti jalan otomatis): double-click `windows/hapus-otomatis.bat`.
- **Habis mengubah `notifier.js`**: double-click `windows/pasang-otomatis.bat` lagi supaya versi baru yang jalan.
- **Log**: `data/notifier.log`.
- Notifier butuh laptop **menyala dan tidak sleep** (termasuk saat layar laptop ditutup). Saat laptop
  sleep, notifikasi tidak terkirim; otomatis jalan lagi saat laptop dinyalakan.

## Jalankan lewat terminal

```
cd notifier
npm install
npm start
```

Kalau berhasil, muncul `Terhubung ke broker ...` dan `Notifier ini AKTIF`. Biarkan terminal terbuka.
Berhenti dengan **Ctrl + C**. Kalau notifier sudah jalan di background, yang di terminal langsung keluar
sendiri (supaya tidak dobel).

## Halaman status

Buka http://localhost:8765 (di Azure: `https://<nama-app>.azurewebsites.net`). Isinya:

- `peran`: `aktif (mengirim push)` atau `cadangan`
- `broker`: `terhubung` / `terputus`
- `perangkat_berlangganan`: jumlah HP/laptop yang sudah menekan "Aktifkan alert"
- `pintu`, `alarm`, `suhu_turun`, `alat`: keadaan terakhir dari ESP32

## Folder data

Dibuat otomatis di `notifier/data/` dan **tidak di-commit** (sudah di `.gitignore`):

| File | Isi |
|---|---|
| `vapid.json` | Kunci pengirim push. **RAHASIA.** Kalau hilang/diganti, semua perangkat harus membuka dashboard lagi supaya berlangganan ulang (otomatis) |
| `langganan.json` | Cadangan daftar perangkat yang berlangganan (sumber utamanya tetap di broker) |
| `notifier.log` | Log saat jalan di background |

Semua notifier (laptop & Azure) **harus memakai kunci VAPID yang sama**. Untuk Azure, salin isi
`data/vapid.json` ke environment variable (lihat [docs/deploy-azure.md](../docs/deploy-azure.md)).

## Pengaturan (environment variable, semuanya opsional)

| Nama | Default | Fungsi |
|---|---|---|
| `PENGINGAT_DETIK` | `10` | Jarak antar pengingat selama pintu masih terbuka (`0` = tanpa pengingat) |
| `MAKS_PENGINGAT` | `0` | Jumlah maksimal pengingat per kejadian (`0` = terus sampai pintu ditutup) |
| `BROKER_URL` | `wss://broker.hivemq.com:8884/mqtt` | Alamat broker |
| `TOPIK` | `fridgeguard/kel-7` | Harus sama dengan ESP32 & dashboard |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | dari `data/vapid.json` | Kunci pengirim push (wajib diisi di Azure) |
| `DATA_DIR` | `notifier/data` | Folder data (di Azure: `/home/data`) |
| `PORT` | `8765` | Port halaman status (Azure mengisi sendiri) |
| `NOTIFIER_ID` | `laptop-<nama komputer>` / `azure-<nama app>` | Nama notifier ini |
| `NOTIFIER_PRIORITAS` | laptop `1`, Azure `10` | Notifier online dengan angka terbesar yang aktif |

## Kalau ada masalah

| Masalah | Penyebab & solusi |
|---|---|
| `Port 8765 sudah dipakai` | Notifier sudah jalan di background. Normal, tidak perlu jalan dua kali |
| `Push "..." tidak dikirim: belum ada perangkat yang berlangganan` | Belum ada yang menekan "Aktifkan alert" di dashboard |
| `Push ... ditolak (kode 403)` | Perangkat itu berlangganan dengan kunci lain. Buka dashboard di perangkat itu, otomatis diperbarui |
| `Notifier ini CADANGAN` | Ada notifier lain (misalnya di Azure) yang sedang aktif. Normal |
| `Terputus dari broker` lalu `Terhubung` lagi | Koneksi ke broker publik sempat putus; tersambung lagi otomatis dan kejadian yang terlewat tetap diproses |
| Push terkirim (`1/1 perangkat`) tapi notifikasi tidak muncul | Masalah di perangkat penerima, lihat [docs/panduan-pengguna.md](../docs/panduan-pengguna.md) |
