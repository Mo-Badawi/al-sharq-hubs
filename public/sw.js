/* Al Sharq Hubs service worker: shows push notifications (new hub join requests).
   It does not cache anything, so the app always loads fresh from the site. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  const title = d.title || 'Al Sharq Hubs';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: 'img/icon-180.png',
    badge: 'img/favicon.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    lang: d.lang || undefined,
    dir: d.lang === 'ar' ? 'rtl' : 'auto',
    data: { url: d.url || './' },
  }));
});

// Tapping the notification opens the app on the right page (or brings an open tab forward).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = list.find(c => c.url.startsWith(self.registration.scope));
    if (open) {
      try { await open.focus(); await open.navigate(url); return; } catch { /* fall through */ }
    }
    await self.clients.openWindow(url);
  })());
});
