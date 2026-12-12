// Etchwell's service worker: it only shows the alerts Etchwell sends (a tag of yours was tapped, a finder shared
// where they are) and opens the right page when one is tapped. Nothing is cached, so pages are always current.
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Etchwell', {
    body: d.body || '', icon: '/c/img/icon-192.png', badge: '/c/img/badge-96.png', tag: d.tag || 'etchwell', renotify: true,
    data: { url: d.url || '/account/' }
  }));
});
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var url = new URL((e.notification.data && e.notification.data.url) || '/account/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if (list[i].url === url && 'focus' in list[i]) return list[i].focus();
    return self.clients.openWindow(url);
  }));
});
