/* Transition worker. Before the SEO move, the Flutter app lived at "/" and registered a
 * root-scope service worker at this URL. Browsers re-fetch this file, so shipping a
 * self-removing worker here drops the old cached app for returning visitors. The Flutter
 * app now lives under /app/ with its own worker. Keep this file until old installs are gone. */
self.addEventListener('install', function () {
  self.skipWaiting();
});
self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    var keys = await caches.keys();
    await Promise.all(keys.map(function (k) { return caches.delete(k); }));
    await self.registration.unregister();
    var clients = await self.clients.matchAll({ type: 'window' });
    clients.forEach(function (c) { c.navigate(c.url); });
  })());
});
