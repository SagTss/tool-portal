// 電波がない時も画面を開けるように、画面の部品だけを控える。ツールの控えは app.js が持つ。
const CACHE = 'portal-shell';
const FILES = ['./', 'app.js', 'style.css', 'manifest.webmanifest', 'icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request);
      if (res.ok && FILES.some((f) => new URL(f, self.registration.scope).href === url.href)) await cache.put(e.request.mode === 'navigate' ? './' : e.request, res.clone());
      return res;
    } catch (err) {
      const old = await cache.match(e.request.mode === 'navigate' ? './' : e.request);
      if (old) return old;
      throw err;
    }
  })());
});
