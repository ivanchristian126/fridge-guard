// =====================================================
// FridgeGuard service worker
// Tetap hidup di browser walaupun tab dashboard ditutup, jadi notifikasi
// push dari notifier (pintu lupa ditutup, alat offline) tetap muncul.
// Tidak ada cache: dashboard tetap dimuat langsung dari server seperti biasa.
// =====================================================

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch (e) { data = { body: event.data ? event.data.text() : "" }; }

  const title = data.title || "FridgeGuard";
  const options = {
    body: data.body || "Ada kabar baru dari kulkas.",
    icon: "icons/icon-192.png",
    badge: "icons/badge-96.png",
    tag: data.tag || "fridgeguard",
    renotify: true,                       // bunyi/getar lagi walau menggantikan notifikasi sebelumnya
    requireInteraction: !!data.penting,   // peringatan tidak hilang sendiri sampai diklik/ditutup
    vibrate: data.penting ? [300, 120, 300, 120, 600] : [150],
    timestamp: data.ts || Date.now(),
    data: { url: data.url || "./#dashboard" },
  };
  event.waitUntil((async () => {
    // pintu sudah ditutup: bersihkan semua tumpukan notifikasi pengingat pintu
    if (data.tutupSemua) {
      const lama = await self.registration.getNotifications();
      lama.filter((n) => (n.tag || "").startsWith("fridgeguard-pintu")).forEach((n) => n.close());
    }
    await self.registration.showNotification(title, options);
  })());
});

// Klik notifikasi: buka dashboard (atau pindah ke tab dashboard yang sudah terbuka)
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const tujuan = new URL((event.notification.data && event.notification.data.url) || "./#dashboard", self.registration.scope).href;
  event.waitUntil((async () => {
    const semua = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const tab of semua) {
      if (tab.url.startsWith(self.registration.scope) && "focus" in tab) return tab.focus();
    }
    if (self.clients.openWindow) return self.clients.openWindow(tujuan);
  })());
});
