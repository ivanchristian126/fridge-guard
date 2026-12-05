// =====================================================
// FridgeGuard Notifier - pengirim notifikasi push (Web Push)
//
// Program kecil ini jalan terus (di laptop atau di Azure) dan:
// 1. Subscribe ke broker MQTT yang sama dengan ESP32 & dashboard.
// 2. Mengumpulkan "langganan push" dari browser yang menekan "Aktifkan alert"
//    di dashboard. Langganan disimpan sebagai pesan retained di broker
//    (<TOPIK>/push/<id>), jadi tetap TANPA database.
// 3. Kalau pintu kulkas lupa ditutup (alarm ON dari ESP32), suhu turun terus padahal
//    pintu tertutup (suhu_alarm ON dari ESP32), atau alat offline,
//    kirim notifikasi push ke semua browser yang berlangganan. Notifikasi tetap
//    masuk walaupun tab dashboard sudah ditutup.
//
// Boleh ada lebih dari satu notifier (misalnya di Azure dan di laptop). Hanya satu
// yang AKTIF mengirim push (prioritas tertinggi, Azure > laptop); sisanya CADANGAN
// yang otomatis mengambil alih kalau notifier aktif mati. Jadi notif tidak dobel.
//
// Jalankan: npm install, lalu npm start   (panduan lengkap: notifier/README.md)
// =====================================================

import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mqtt from "mqtt";
import * as webpush from "web-push";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const env = process.env;
const DI_AZURE = !!env.WEBSITE_SITE_NAME;   // variabel ini otomatis ada di Azure App Service

// ---------- Pengaturan (bisa diganti lewat environment variable) ----------
const BROKER_URL = env.BROKER_URL || "wss://broker.hivemq.com:8884/mqtt";
const TOPIK = env.TOPIK || "fridgeguard/kel-7";          // harus sama dengan ESP32 & dashboard
const PORT = Number(env.PORT) || 8765;                     // halaman status (Azure mengisi PORT sendiri)
const DATA_DIR = env.DATA_DIR || path.join(DIR, "data");   // vapid.json, langganan.json, notifier.log
const KONTAK = env.VAPID_SUBJECT || "https://github.com/ivanchristian126/fridge-guard";
const PENGINGAT_DETIK = numEnv("PENGINGAT_DETIK", 10);     // pengingat tiap N detik selama pintu masih terbuka (0 = mati)
const MAKS_PENGINGAT = numEnv("MAKS_PENGINGAT", 0);        // maksimal pengingat per kejadian (0 = terus sampai pintu ditutup)
const ID = bersihkanId(env.NOTIFIER_ID || (DI_AZURE ? "azure-" + env.WEBSITE_SITE_NAME : "laptop-" + os.hostname()));
const PRIORITAS = numEnv("NOTIFIER_PRIORITAS", DI_AZURE ? 10 : 1);   // angka lebih besar = lebih diutamakan
const MAKS_LANGGANAN = 200;
const DATA_BASI_MS = 30000;                                // data ESP32 tidak masuk > 30 detik = jangan kirim pengingat

// Hanya kirim ke layanan push resmi browser (Chrome/Edge/Firefox/Safari).
// Topik di broker publik bisa diisi siapa saja, jadi alamat lain ditolak.
const HOST_PUSH = [
  "fcm.googleapis.com", "android.googleapis.com",   // Chrome, Edge Android, Opera, Samsung Internet
  "push.services.mozilla.com",                      // Firefox
  "notify.windows.com",                             // Edge di Windows
  "push.apple.com",                                 // Safari (Mac, iPhone, iPad)
  ...(env.PUSH_HOST_TAMBAHAN || "").split(",").map((h) => h.trim()).filter(Boolean),
];

function numEnv(nama, bawaan) {
  const n = Number(env[nama]);
  return env[nama] !== undefined && env[nama] !== "" && Number.isFinite(n) && n >= 0 ? n : bawaan;
}
function bersihkanId(s) { return String(s).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, 40) || "notifier"; }

const jamFmt = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
function log(...isi) { console.log(`[${jamFmt.format(new Date())}]`, ...isi); }

function durasi(detik) {
  detik = Math.max(0, Math.round(detik));
  if (detik < 60) return detik + " detik";
  if (detik < 3600) return Math.floor(detik / 60) + " mnt " + (detik % 60) + " dtk";
  return Math.floor(detik / 3600) + " jam " + Math.floor((detik % 3600) / 60) + " mnt";
}

// =====================================================
// FOLDER DATA
// Versi lama menyimpan file langsung di folder notifier/. Pindahkan ke notifier/data/.
// =====================================================
fs.mkdirSync(DATA_DIR, { recursive: true });
if (!env.DATA_DIR) {
  for (const [lama, baru] of [["vapid.json", "vapid.json"], ["langganan.json", "langganan.json"], ["notifier.log", "notifier-lama.log"]]) {
    const dari = path.join(DIR, lama), ke = path.join(DATA_DIR, baru);
    try { if (fs.existsSync(dari) && !fs.existsSync(ke)) { fs.renameSync(dari, ke); log(`${lama} dipindah ke folder data/`); } }
    catch { /* file masih dipakai program lain: biarkan */ }
  }
}

// =====================================================
// KUNCI VAPID (identitas pengirim push)
// Kunci publik diumumkan ke dashboard lewat topik <TOPIK>/notifier/<id>.
// Kunci privat RAHASIA: jangan di-commit ke GitHub.
// Semua notifier (laptop & Azure) harus memakai kunci yang SAMA.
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
  fs.writeFileSync(file, JSON.stringify(k, null, 2));
  log("Kunci VAPID baru dibuat dan disimpan di", file, "(rahasia, jangan di-commit)");
  if (DI_AZURE) log("PERINGATAN: di Azure sebaiknya isi VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY (salin dari data/vapid.json di laptop).");
  return k;
}
const VAPID = muatVapid();
const opsiVapid = { subject: KONTAK, publicKey: VAPID.publicKey, privateKey: VAPID.privateKey };

// =====================================================
// DAFTAR LANGGANAN
// Sumber utama: pesan retained <TOPIK>/push/<id> di broker.
// data/langganan.json hanya cadangan kalau broker publik kehilangan pesan retained.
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
  if (client && client.connected) client.publish(`${TOPIK}/push/${id}`, "", { retain: true, qos: 1 });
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
    if (baru && aktif()) kirimKe(id, pesan("sapaan", "Notifikasi FridgeGuard aktif",
      "Peringatan pintu kulkas akan tetap masuk walaupun dashboard ditutup.", { ttl: 600, urgency: "normal" }))
      .then((ok) => ok && log(`Notif sapaan terkirim ke ${id}`));
  }
}

// Tombol "Tes push dari server" di dashboard: kirim push ke satu perangkat saja (maks. 1x per 5 detik)
const tesTerakhir = new Map();
function kirimTes(id) {
  if (!aktif()) return;
  if (!langganan.has(id)) { log(`Tes push untuk ${id} diabaikan: perangkat belum berlangganan`); return; }
  if (Date.now() - (tesTerakhir.get(id) || 0) < 5000) return;
  tesTerakhir.set(id, Date.now());
  kirimKe(id, pesan("tes", "Tes notifikasi FridgeGuard", "Notifikasi push dari server sudah jalan di perangkat ini.", { ttl: 60 }))
    .then((ok) => ok && log(`Tes push terkirim ke ${id}`));
}

// =====================================================
// BEBERAPA NOTIFIER: siapa yang aktif?
// Tiap notifier mengumumkan diri di <TOPIK>/notifier/<id> (retained).
// Yang aktif = prioritas tertinggi yang online; kalau sama, yang paling lama jalan.
// =====================================================
const mulai = Date.now();
const notifierLain = new Map();   // id -> { prioritas, sejak, vapid }
let statusAktif = null;

function aktif() {
  for (const [id, n] of notifierLain) {
    if (n.prioritas > PRIORITAS) return false;
    if (n.prioritas === PRIORITAS && (n.sejak < mulai || (n.sejak === mulai && id < ID))) return false;
  }
  return true;
}
function cekPeran() {
  const sekarang = aktif();
  if (sekarang === statusAktif) return;
  statusAktif = sekarang;
  if (sekarang) log(`Notifier ini AKTIF (id ${ID}, prioritas ${PRIORITAS}): push dikirim dari sini.`);
  else log(`Notifier ini CADANGAN: notifier ${[...notifierLain.keys()].join(", ")} sedang aktif. Push dikirim dari sana; notifier ini mengambil alih kalau notifier itu mati.`);
}
function terimaInfoNotifier(id, payload) {
  if (id === ID) return;
  let info = null;
  try { info = JSON.parse(payload.toString()); } catch { /* kosong / rusak */ }
  if (info && info.status === "online") {
    if (!notifierLain.has(id)) log(`Notifier lain online: ${id} (prioritas ${info.prioritas ?? "?"})`);
    if (info.vapid && info.vapid !== VAPID.publicKey) log(`PERINGATAN: kunci VAPID notifier ${id} BEDA dengan notifier ini. Samakan kuncinya (lihat notifier/README.md), kalau tidak notif tidak sampai saat ganti notifier.`);
    notifierLain.set(id, { prioritas: Number(info.prioritas) || 0, sejak: Number(info.sejak) || 0, vapid: info.vapid });
  } else if (notifierLain.delete(id)) {
    log(`Notifier ${id} offline.`);
  }
  cekPeran();
}

// =====================================================
// KIRIM PUSH
// tag   = penanda notifikasi di layar (tag sama = menggantikan notifikasi lama)
// topik = penanda di layanan push: kalau HP sedang offline, hanya pesan terakhir per topik yang dikirim
// =====================================================
function pesan(tag, title, body, opsi = {}) {
  return { tag: "fridgeguard-" + tag, title, body, penting: !!opsi.penting, tutupSemua: !!opsi.tutupSemua, ts: Date.now(), url: "./#dashboard",
    ttl: opsi.ttl ?? 3600, urgency: opsi.urgency || "high", topik: "fridgeguard-" + (opsi.topik || tag) };
}

async function kirimKe(id, p) {
  const s = langganan.get(id);
  if (!s) return false;
  const { ttl, urgency, topik, ...isi } = p;
  try {
    await webpush.sendNotification(s, JSON.stringify(isi), {
      vapidDetails: opsiVapid, TTL: ttl, urgency, topic: topik, timeout: 15000,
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
  if (!aktif()) return;   // cadangan: notifier yang aktif yang mengirim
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
  suhuTurun: false,     // ESP32 mendeteksi suhu turun terus saat pintu tertutup
  suhu: null,           // suhu terakhir (°C)
  pengingatKe: 0,
  timer: null,
};
const lamaBuka = () => (st.bukaSejak ? (Date.now() - st.bukaSejak) / 1000 : null);
const teksLama = (awal) => (lamaBuka() === null ? "" : `${awal} ${durasi(lamaBuka())}. `);

function mulaiPengingat() {
  hentikanPengingat();
  if (!PENGINGAT_DETIK) return;
  st.timer = setInterval(() => {
    if (!st.alarm || st.pintu !== "TERBUKA" || st.alat === "offline") return hentikanPengingat();
    if (Date.now() - st.dataAt > DATA_BASI_MS) return;   // data tidak masuk, tunggu kabar dari alat
    st.pengingatKe++;
    // tag beda tiap pengingat: notifikasinya MENUMPUK di layar (sengaja "spam" supaya tidak diabaikan).
    // Semua tumpukan ini dihapus otomatis begitu pintu ditutup.
    kirimSemua(pesan("pintu-" + st.pengingatKe, "Pintu kulkas MASIH terbuka!",
      teksLama("Sudah terbuka") + `Segera tutup pintunya! (pengingat ke-${st.pengingatKe})`, { penting: true, topik: "pintu" }));
    if (MAKS_PENGINGAT && st.pengingatKe >= MAKS_PENGINGAT) hentikanPengingat();
  }, PENGINGAT_DETIK * 1000);
}
function hentikanPengingat() { clearInterval(st.timer); st.timer = null; st.pengingatKe = 0; }

// baru     = kejadian yang perlu ditanggapi (bukan keadaan lama)
// retained = pesan simpanan broker (dikirim saat notifier baru tersambung)
function prosesPesan(sub, isi, baru, retained) {
  if (sub === "data") {
    let d;
    try { d = JSON.parse(isi); } catch { return; }
    if (retained) return;   // data simpanan bisa sudah lama
    st.dataAt = Date.now();
    if (typeof d.suhu === "number") st.suhu = d.suhu;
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
        kirimSemua(pesan("pintu", "Pintu kulkas sudah ditutup", teksLama("Tadi terbuka").trim() || "Aman, pintu sudah tertutup.", { urgency: "normal", tutupSemua: true }));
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

  else if (sub === "suhu_alarm") {
    const on = isi === "ON";
    const berubah = baru && on !== st.suhuTurun;
    st.suhuTurun = on;
    if (!berubah) return;
    log("Suhu turun terus:", on ? "ON" : "OFF");
    const kini = st.suhu === null ? "" : ` Sekarang ${st.suhu.toFixed(1).replace(".", ",")} °C.`;
    if (on) {
      kirimSemua(pesan("suhu", "Suhu kulkas turun terus!",
        `Suhu di sekitar kulkas terus turun padahal pintu tertutup.${kini} Cek apakah pintu tertutup rapat atau karet pintunya bocor.`, { penting: true }));
    } else {
      kirimSemua(pesan("suhu", "Suhu kulkas kembali normal", `Suhu di sekitar kulkas sudah naik lagi.${kini}`, { urgency: "normal" }));
    }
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
const TOPIK_SAYA = `${TOPIK}/notifier/${ID}`;
const infoSaya = (status) => JSON.stringify({ status, id: ID, prioritas: PRIORITAS, sejak: mulai, vapid: VAPID.publicKey, lokasi: DI_AZURE ? "azure" : "laptop" });
let client = null;
let koneksiKe = 0;

function mulaiMqtt() {
  client = mqtt.connect(BROKER_URL, {
    clientId: "fridgeguard-notifier-" + Math.random().toString(16).slice(2, 10),
    reconnectPeriod: 5000,
    connectTimeout: 15000,
    keepalive: 30,
    // kalau notifier mati mendadak, broker mengabari dashboard & notifier lain bahwa notifier ini offline
    will: { topic: TOPIK_SAYA, payload: infoSaya("offline"), qos: 1, retain: true },
  });

  client.on("connect", () => {
    koneksiKe++;
    log("Terhubung ke broker", BROKER_URL);
    client.publish(TOPIK_SAYA, infoSaya("online"), { qos: 1, retain: true });
    if (koneksiKe === 1) client.publish(TOPIK + "/notifier", "", { qos: 1, retain: true });   // hapus info dari notifier versi lama
    client.subscribe(TOPIK + "/#", (err) => {
      if (err) log("Gagal subscribe:", err.message);
      else log(`Memantau ${TOPIK}/# - ${langganan.size} perangkat berlangganan`);
      setTimeout(cekPeran, 1500);   // tunggu info notifier lain (pesan retained) dulu
    });
  });
  client.on("reconnect", () => log("Menghubungkan ulang ke broker..."));
  client.on("offline", () => log("Terputus dari broker"));
  client.on("error", (err) => log("MQTT error:", err.message));

  client.on("message", (topic, payload, packet) => {
    if (!topic.startsWith(TOPIK + "/")) return;
    const sub = topic.slice(TOPIK.length + 1);
    if (sub.startsWith("notifier/")) return terimaInfoNotifier(sub.slice(9), payload);
    if (sub.startsWith("push/")) return terimaLangganan(sub.slice(5), payload, !packet.retain);
    if (sub === "push-tes") return packet.retain ? undefined : kirimTes(payload.toString().trim());
    // Saat koneksi pertama, pesan retained = keadaan awal (bukan kejadian).
    // Saat tersambung ULANG, pesan retained yang berbeda = kejadian yang terlewat selama terputus.
    prosesPesan(sub, payload.toString().trim(), !packet.retain || koneksiKe > 1, packet.retain);
  });
}

// =====================================================
// HALAMAN STATUS (http://localhost:8765, di Azure: https://<nama-app>.azurewebsites.net)
// Port ini sekaligus penanda "notifier sudah jalan di komputer ini", supaya tidak
// ada dua notifier di satu komputer.
// =====================================================
const dariKomputerIni = (req) => !DI_AZURE && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);

const server = http.createServer((req, res) => {
  // /stop hanya bisa dari komputer ini sendiri (dipakai skrip di folder windows/), tidak aktif di Azure
  if (req.url === "/stop" && dariKomputerIni(req)) {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("Notifier dimatikan\n");
    return berhenti();
  }
  if (req.url !== "/" && !req.url.startsWith("/health")) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  res.end(JSON.stringify({
    layanan: "FridgeGuard notifier",
    id: ID,
    peran: aktif() ? "aktif (mengirim push)" : "cadangan",
    broker: client && client.connected ? "terhubung" : "terputus",
    topik: TOPIK,
    perangkat_berlangganan: langganan.size,
    notifier_lain: [...notifierLain.keys()],
    pintu: st.pintu, alarm: st.alarm, suhu_turun: st.suhuTurun, alat: st.alat,
    berjalan_sejak: new Date(mulai).toISOString(),
  }, null, 2));
});
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    log(`Port ${PORT} sudah dipakai: notifier lain sudah jalan di komputer ini (di background atau terminal lain). Notifier ini keluar supaya notif tidak dobel.`);
    process.exit(0);
  }
  log("Halaman status error:", err.message);
});
server.listen(PORT, () => {
  log(`FridgeGuard notifier ${ID} (${DI_AZURE ? "Azure" : "laptop"}, prioritas ${PRIORITAS}). Halaman status: http://localhost:${PORT}`);
  mulaiMqtt();
});

// Matikan dengan rapi (Ctrl+C / hapus-otomatis.bat / Azure restart): kabari bahwa notifier ini offline
let sedangBerhenti = false;
function berhenti() {
  if (sedangBerhenti) return;
  sedangBerhenti = true;
  log("Notifier berhenti.");
  hentikanPengingat();
  clearTimeout(timerSimpan);
  try { fs.writeFileSync(FILE_LANGGANAN, JSON.stringify(Object.fromEntries(langganan), null, 2)); } catch {}
  setTimeout(() => process.exit(0), 3000).unref();
  if (!client || !client.connected) return process.exit(0);
  client.publish(TOPIK_SAYA, infoSaya("offline"), { qos: 1, retain: true }, () => client.end(false, () => process.exit(0)));
}
process.on("SIGINT", berhenti);
process.on("SIGTERM", berhenti);

// Jalan tanpa diawasi: error tak terduga dicatat saja, notifier tetap jalan
process.on("uncaughtException", (err) => log("Error tak terduga:", err && err.stack ? err.stack : err));
process.on("unhandledRejection", (err) => log("Error tak terduga (promise):", err && err.message ? err.message : err));
