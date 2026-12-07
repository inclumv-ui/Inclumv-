/* IncluMV service worker: always tries the network first, so updates arrive at once; falls back to the last copy when offline. */
const CACHE = 'imv-v1';
self.addEventListener('install', e => { self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(r).then(res => {
    if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then(cc => cc.put(r, c)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || caches.match('/'))));
});
