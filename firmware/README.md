# Firmware ESP32

`FridgeGuard_MQTT/FridgeGuard_MQTT.ino` adalah program ESP32 untuk Arduino IDE. Program ini membaca
sensor, menyalakan LED peringatan, dan mengirim data ke dashboard lewat MQTT.

## Rangkaian

| Komponen | Pin ESP32 |
|---|---|
| DHT22 (modul `+ out -`) | `+` ke 3V3, `-` ke GND, `out` ke D4 |
| Magnetic switch | kabel 1 ke D18, kabel 2 ke GND |
| LED kuning | D19 ke resistor 220 ohm ke kaki panjang LED, kaki pendek ke GND |
| LED biru | bawaan board (D2) |

Perilaku LED:

- Pintu tertutup: semua LED mati
- Pintu terbuka sampai 5 detik: LED kuning menyala
- Pintu terbuka lebih dari 5 detik: LED kuning + biru berkedip, dan alarm `ON` dikirim ke broker
  (ini yang memicu notifikasi push "Pintu kulkas lupa ditutup!")

Batas 5 detik diatur di `BATAS_PINTU_TERBUKA` (dalam milidetik). Untuk demo 5 detik pas; kalau dipakai
beneran, naikkan misalnya ke `60000` (1 menit) supaya tidak ada notifikasi setiap mengambil barang.

## Upload ke ESP32 (Arduino IDE)

1. Buka `FridgeGuard_MQTT/FridgeGuard_MQTT.ino` di Arduino IDE.
2. Install library **DHT sensor library** dan **Adafruit Unified Sensor** (Adafruit) dari Library Manager.
   PubSubClient sudah ikut di folder `src/`, tidak perlu install.
3. Isi `WIFI_SSID` dan `WIFI_PASS` di bagian atas file. ESP32 hanya bisa WiFi **2.4 GHz** (paling aman pakai
   hotspot HP). **Jangan commit password asli ke GitHub.**
4. Pilih board **ESP32 Dev Module**, upload, lalu buka Serial Monitor **115200**.
   Tunggu tulisan `[MQTT] Konek ke broker... OK`.
5. Buka dashboard: status "Alat: online" dan data suhu/kelembapan mulai masuk.

## Data yang dikirim

| Topik | Isi | Kapan |
|---|---|---|
| `fridgeguard/kel-7/data` | JSON `suhu`, `lembap`, `pintu`, `alarm`, `buka_detik`, `uptime`, `ts` | tiap 1 detik |
| `fridgeguard/kel-7/pintu` | `TERBUKA` / `TERTUTUP` | saat berubah |
| `fridgeguard/kel-7/alarm` | `ON` / `OFF` | saat berubah |
| `fridgeguard/kel-7/status` | `online`, atau `offline` otomatis lewat Last Will saat ESP32 putus | saat konek / putus |

Semua dikirim sebagai pesan retained, jadi dashboard yang baru dibuka langsung mendapat data terakhir.
Topik (`TOPIK`) harus sama persis dengan di dashboard dan notifier.

> Project PlatformIO kelompok (simulasi Wokwi di VS Code) disimpan terpisah, di luar repo ini.
