// =====================================================
// FridgeGuard Notifier - pengirim notifikasi push (Web Push)
//
// Program kecil ini jalan terus (di laptop / server) dan:
// 1. Subscribe ke broker MQTT yang sama dengan ESP32 & dashboard.
// 2. Mengumpulkan "langganan push" dari browser yang menekan "Aktifkan alert"
//    di dashboard. Langganan disimpan sebagai pesan retained di broker
//    (<TOPIK>/push/<id>), jadi tetap TANPA database.
// 3. Kalau pintu kulkas lupa ditutup (alarm ON dari ESP32) atau alat offline,
//    kirim notifikasi push ke semua browser yang berlangganan. Notifikasi tetap
//    masuk walaupun tab dashboard sudah ditutup.
//
// Jalankan: npm install, lalu npm start
// =====================================================

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mqtt from "mqtt";
import * as webpush from "web-push";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;

// ---------- Pengaturan (bisa diganti lewat environment variable) ----------
const BROKER_URL = env.BROKER_URL || "wss://broker.hivemq.com:8884/mqtt";
const TOPIK = env.TOPIK || "fridgeguard/kel-7";        // harus sama dengan ESP32 & dashboard
const PORT = Number(env.PORT) || 8080;                   // halaman status (dipakai Azure untuk cek app hidup)
const DATA_DIR = env.DATA_DIR || DIR;                    // tempat vapid.json & langganan.json
const KONTAK = env.VAPID_SUBJECT || "https://github.com/ivanchristian126/fridge-guard";
const PENGINGAT_DETIK = numEnv("PENGINGAT_DETIK", 60);   // kirim pengingat tiap N detik selama pintu masih terbuka (0 = mati)
const MAKS_PENGINGAT = numEnv("MAKS_PENGINGAT", 10);     // maksimal jumlah pengingat per kejadian
const MAKS_LANGGANAN = 200;
const DATA_BASI_MS = 30000;                              // data ESP32 tidak masuk > 30 detik = jangan kirim pengingat

// Hanya kirim ke layanan push resmi browser (Chrome/Edge/Firefox/Safari).
// Topik di broker publik bisa diisi siapa saja, jadi alamat lain ditolak.
const HOST_PUSH = [
  "fcm.googleapis.com", "android.googleapis.com",   // Chrome, Edge Android, Opera, Samsung
  "push.services.mozilla.com",                      // Firefox
  "notify.windows.com",                             // Edge di Windows
  "push.apple.com",                                 // Safari (Mac & iPhone)
  ...(env.PUSH_HOST_TAMBAHAN || "").split(",").map((h) => h.trim()).filter(Boolean),
];

function numEnv(nama, bawaan) {
  const n = Number(env[nama]);
  return env[nama] !== undefined && Number.isFinite(n) && n >= 0 ? n : bawaan;
}

const jamFmt = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function log(...isi) { console.log(`[${jamFmt.format(new Date())}]`, ...isi); }

function durasi(detik) {
  detik = Math.max(0, Math.round(detik));
  if (detik < 60) return detik + " detik";
  if (detik < 3600) return Math.floor(detik / 60) + " mnt " + (detik % 60) + " dtk";
  return Math.floor(detik / 3600) + " jam " + Math.floor((detik % 3600) / 60) + " mnt";
}

// =====================================================
// KUNCI VAPID (identitas pengirim push)
// Kunci publik diumumkan ke dashboard lewat topik <TOPIK>/notifier.
// Kunci privat RAHASIA: jangan di-commit ke GitHub.
// =====================================================
function muatVapid() {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    log("Kunci VAPID diambil dari environment variable.");
    return { publicKey: env.VAPID_PUBLIC_KEY.trim(), privateKey: env.VAPID_PRIVATE_KEY.trim() };
  }
  const file = path.join(DATA_DIR, "vapid.json");
  try {
    const k = JSON.parse(fs.readFileSync(file, "utf8"));
    if (k.publicKey && k.privateKey) { log("Kunci VAPID diambil dari", file); return k; }
  } catch { /* belum ada, buat baru */ }
  const k = webpush.generateVAPIDKeys();
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(k, null, 2));
  log("Kunci VAPID baru dibuat dan disimpan di", file, "(rahasia, jangan di-commit)");
  return k;
}
const VAPID = muatVapid();
const opsiVapid = { subject: KONTAK, publicKey: VAPID.publicKey, privateKey: VAPID.privateKey };

// =====================================================
// DAFTAR LANGGANAN
// Sumber utama: pesan retained <TOPIK>/push/<id> di broker.
// langganan.json hanya cadangan kalau broker publik kehilangan pesan retained.
// =====================================================
const langganan = new Map();   // id -> { endpoint, keys: { p256dh, auth }, t }
const FILE_LANGGANAN = path.join(DATA_DIR, "langganan.json");

try {
  const isi = JSON.parse(fs.readFileSync(FILE_LANGGANAN, "utf8"));
  for (const [id, s] of Object.entries(isi)) if (langgananValid(id, s)) langganan.set(id, s);
  log(`Cadangan langganan dimuat: ${langganan.size} perangkat`);
} catch { /* belum ada cadangan */ }

let timerSimpan = null;
function simpanCadangan() {
  clearTimeout(timerSimpan);
  timerSimpan = setTimeout(() => {
    try { fs.writeFileSync(FILE_LANGGANAN, JSON.stringify(Object.fromEntries(langganan), null, 2)); }
    catch (e) { log("Gagal menyimpan langganan.json:", e.message); }
  }, 500);
}

function langgananValid(id, s) {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id) || !s || typeof s !== "object") return false;
  if (typeof s.keys?.p256dh !== "string" || typeof s.keys?.auth !== "string") return false;
  try {
    const u = new URL(s.endpoint);
    return u.protocol === "https:" && HOST_PUSH.some((h) => u.hostname === h || u.hostname.endsWith("." + h));
  } catch { return false; }
}

function hapusLangganan(id, alasan) {
  if (!langganan.delete(id)) return;
  log(`Langganan ${id} dihapus (${alasan}). Sisa ${langganan.size} perangkat.`);
  simpanCadangan();
  // hapus juga pesan retained-nya di broker (payload kosong + retain = hapus)
  if (client.connected) client.publish(`${TOPIK}/push/${id}`, "", { retain: true, qos: 1 });
}

function terimaLangganan(id, payload, baru) {
  const isi = payload.toString().trim();
  if (!isi) {   // pesan kosong = browser berhenti berlangganan
    if (langganan.delete(id)) { log(`Langganan ${id} berhenti. Sisa ${langganan.size} perangkat.`); simpanCadangan(); }
    return;
  }
  let s;
  try { s = JSON.parse(isi); } catch { return; }
  if (!langgananValid(id, s)) { log(`Langganan ${id} diabaikan (format/alamat tidak valid)`); return; }
  const lama = langganan.get(id);
  if (!lama && langganan.size >= MAKS_LANGGANAN) { log("Batas jumlah langganan tercapai, langganan baru diabaikan"); return; }
  langganan.set(id, { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, t: Number(s.t) || Date.now() });
  simpanCadangan();
  if (!lama || lama.endpoint !== s.endpoint) {
    log(`Langganan ${baru ? "baru" : "tersimpan"} ${id} (${new URL(s.endpoint).hostname}). Total ${langganan.size} perangkat.`);
    // sapaan hanya untuk perangkat yang BARU saja menekan "Aktifkan alert"
    if (baru) kirimKe(id, pesan("sapaan", "Notifikasi FridgeGuard aktif",
      "Peringatan pintu kulkas akan tetap masuk walaupun dashboard ditutup.", { ttl: 600, urgency: "normal" }));
  }
}

// =====================================================
// KIRIM PUSH
// =====================================================
function pesan(tag, title, body, opsi = {}) {
  return { tag: "fridgeguard-" + tag, title, body, penting: !!opsi.penting, ts: Date.now(), url: "./#dashboard", ttl: opsi.ttl ?? 3600, urgency: opsi.urgency || "high" };
}

async function kirimKe(id, p) {
  const s = langganan.get(id);
  if (!s) return false;
  const { ttl, urgency, ...isi } = p;
  try {
    await webpush.sendNotification(s, JSON.stringify(isi), {
      vapidDetails: opsiVapid, TTL: ttl, urgency, topic: p.tag, timeout: 15000,
    });
    return true;
  } catch (err) {
    const kode = err.statusCode;
    if (kode === 404 || kode === 410) hapusLangganan(id, `sudah tidak aktif, kode ${kode}`);
    else if (kode === 401 || kode === 403) log(`Push ke ${id} ditolak (kode ${kode}): perangkat ini berlangganan dengan kunci VAPID lain. Buka dashboard di perangkat itu supaya langganannya diperbarui.`);
    else log(`Push ke ${id} gagal:`, kode || "", err.body || err.message);
    return false;
  }
}

async function kirimSemua(p) {
  if (!langganan.size) { log(`"${p.title}" tidak dikirim: belum ada perangkat yang berlangganan`); return; }
  const hasil = await Promise.all([...langganan.keys()].map((id) => kirimKe(id, p)));
  log(`Push "${p.title}" terkirim ke ${hasil.filter(Boolean).length}/${hasil.length} perangkat`);
}

// =====================================================
// LOGIKA PERINGATAN
// =====================================================
const st = {
  pintu: null,          // "TERBUKA" / "TERTUTUP"
  alarm: false,
  alat: null,           // "online" / "offline"
  bukaSejak: null,      // waktu pintu mulai terbuka (ms)
  dataAt: 0,            // waktu data terakhir diterima
  adaPeringatan: false, // pintu yang sedang/terakhir terbuka sempat memicu peringatan
  pengingatKe: 0,
  timer: null,
};
const lamaBuka = () => (st.bukaSejak ? (Date.now() - st.bukaSejak) / 1000 : null);
const teksLama = (awal) => (lamaBuka() === null ? "" : `${awal} ${durasi(lamaBuka())}. `);

function mulaiPengingat() {
  hentikanPengingat();
  if (!PENGINGAT_DETIK || !MAKS_PENGINGAT) return;
  st.timer = setInterval(() => {
    if (!st.alarm || st.pintu !== "TERBUKA" || st.alat === "offline") return hentikanPengingat();
    if (Date.now() - st.dataAt > DATA_BASI_MS) return;   // data tidak masuk, tunggu kabar dari alat
    st.pengingatKe++;
    kirimSemua(pesan("pintu", "Pintu kulkas MASIH terbuka!",
      teksLama("Sudah terbuka") + "Segera tutup pintunya.", { penting: true }));
    if (st.pengingatKe >= MAKS_PENGINGAT) hentikanPengingat();
  }, PENGINGAT_DETIK * 1000);
}
function hentikanPengingat() { clearInterval(st.timer); st.timer = null; st.pengingatKe = 0; }

function prosesPesan(sub, isi, baru) {
  // Pesan retained = keadaan lama saat notifier baru tersambung, bukan kejadian baru: tidak dikirim push.
  if (sub === "data") {
    let d;
    try { d = JSON.parse(isi); } catch { return; }
    if (!baru) return;
    st.dataAt = Date.now();
    if (d.pintu === "TERBUKA" && typeof d.buka_detik === "number") st.bukaSejak = Date.now() - d.buka_detik * 1000;
  }

  else if (sub === "pintu") {
    if (isi !== "TERBUKA" && isi !== "TERTUTUP") return;
    const berubah = baru && isi !== st.pintu;
    st.pintu = isi;
    if (!berubah) return;
    log("Pintu", isi);
    if (isi === "TERBUKA") {
      st.bukaSejak = Date.now();
      st.adaPeringatan = false;
    } else {
      hentikanPengingat();
      if (st.adaPeringatan) {
        kirimSemua(pesan("pintu", "Pintu kulkas sudah ditutup", teksLama("Tadi terbuka").trim() || "Aman, pintu sudah tertutup.", { urgency: "normal" }));
      }
      st.adaPeringatan = false;
      st.bukaSejak = null;
    }
  }

  else if (sub === "alarm") {
    const on = isi === "ON";
    const naik = baru && on && !st.alarm;
    st.alarm = on;
    if (naik) {
      log("ALARM: pintu terbuka terlalu lama");
      st.adaPeringatan = true;
      kirimSemua(pesan("pintu", "Pintu kulkas lupa ditutup!",
        teksLama("Sudah terbuka") + "Segera tutup pintunya.", { penting: true }));
      mulaiPengingat();
    }
    if (!on) hentikanPengingat();
  }

  else if (sub === "status") {
    const s = isi === "offline" ? "offline" : "online";
    if (baru && s !== st.alat) {
      log("Alat", s);
      if (s === "offline") {
        hentikanPengingat();
        kirimSemua(pesan("alat", "FridgeGuard offline", "Alat terputus dari internet, kondisi kulkas tidak terpantau.", { penting: true }));
      } else if (st.alat === "offline") {
        kirimSemua(pesan("alat", "FridgeGuard online lagi", "Alat tersambung kembali.", { urgency: "normal" }));
      }
    }
    st.alat = s;
  }
}

// =====================================================
// MQTT
// =====================================================
const TOPIK_NOTIFIER = TOPIK + "/notifier";
const infoNotifier = (status) => JSON.stringify({ status, vapid: VAPID.publicKey, sejak: Date.now() });

const client = mqtt.connect(BROKER_URL, {
  clientId: "fridgeguard-notifier-" + Math.random().toString(16).slice(2, 10),
  reconnectPeriod: 5000,
  connectTimeout: 15000,
  keepalive: 30,
  // kalau notifier mati mendadak, broker mengabari dashboard bahwa notifier offline
  will: { topic: TOPIK_NOTIFIER, payload: infoNotifier("offline"), qos: 1, retain: true },
});

client.on("connect", () => {
  log("Terhubung ke broker", BROKER_URL);
  client.publish(TOPIK_NOTIFIER, infoNotifier("online"), { qos: 1, retain: true });
  client.subscribe(TOPIK + "/#", (err) => {
    if (err) log("Gagal subscribe:", err.message);
    else log(`Memantau ${TOPIK}/# - ${langganan.size} perangkat berlangganan`);
  });
});
client.on("reconnect", () => log("Menghubungkan ulang ke broker..."));
client.on("offline", () => log("Terputus dari broker"));
client.on("error", (err) => log("MQTT error:", err.message));

client.on("message", (topic, payload, packet) => {
  if (!topic.startsWith(TOPIK + "/")) return;
  const sub = topic.slice(TOPIK.length + 1);
  if (sub.startsWith("push/")) return terimaLangganan(sub.slice(5), payload, !packet.retain);
  prosesPesan(sub, payload.toString().trim(), !packet.retain);
});

// =====================================================
// HALAMAN STATUS (http://localhost:8080) - juga dipakai Azure untuk cek app hidup
// =====================================================
const mulai = Date.now();
http.createServer((req, res) => {
  if (req.url !== "/" && !req.url.startsWith("/health")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  res.end(JSON.stringify({
    layanan: "FridgeGuard notifier",
    broker: client.connected ? "terhubung" : "terputus",
    topik: TOPIK,
    perangkat_berlangganan: langganan.size,
    pintu: st.pintu, alarm: st.alarm, alat: st.alat,
    berjalan_sejak: new Date(mulai).toISOString(),
  }, null, 2));
}).listen(PORT, () => log(`Halaman status: http://localhost:${PORT}`));

// Matikan dengan rapi (Ctrl+C): kabari dashboard bahwa notifier offline
function berhenti() {
  log("Notifier berhenti.");
  hentikanPengingat();
  clearTimeout(timerSimpan);
  try { fs.writeFileSync(FILE_LANGGANAN, JSON.stringify(Object.fromEntries(langganan), null, 2)); } catch {}
  if (!client.connected) process.exit(0);
  client.publish(TOPIK_NOTIFIER, infoNotifier("offline"), { qos: 1, retain: true }, () => client.end(false, () => process.exit(0)));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGINT", berhenti);
process.on("SIGTERM", berhenti);
