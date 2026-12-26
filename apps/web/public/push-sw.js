// Dimuat oleh service worker utama (workbox importScripts).
// Menampilkan notifikasi dari server dan membuka halamannya saat disentuh.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Siaga Logistik', {
      body: data.body || '',
      // Kabar bertanda sama menggantikan yang lama, tetapi tetap berbunyi lagi.
      tag: data.tag,
      renotify: Boolean(data.tag),
      icon: '/icon-192.png',
      lang: 'id',
      data: { url: data.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Hanya halaman aplikasi ini sendiri yang boleh dibuka.
  const target = new URL(event.notification.data?.url || '/', self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((client) => client.url.startsWith(self.location.origin));
      if (open) {
        await open.focus();
        try {
          await open.navigate(url);
          return;
        } catch {
          // Jendela yang belum dikendalikan service worker tidak bisa dipindah halamannya.
        }
      }
      await self.clients.openWindow(url);
    })(),
  );
});
