/* CropMate Service Worker — offline-first cache for same-origin static assets only */
const CACHE_NAME = 'cropmate-v4.5';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './styles.css?v=4.5',
  './manifest.json',
  './assets/icon.png',
  './assets/favicon.png',
  './assets/logo-full.png',
  './vendor/pdf-lib.min.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/qrcode.js',
  './js/detect.js?v=4.5',
  './js/caption.js?v=4.5',
  './js/engine.js?v=4.5',
  './js/grid.js?v=4.5',
  './js/app.js?v=4.5',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Never intercept cross-origin requests (e.g. privacy-friendly Cloudflare Web Analytics beacon)
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then(cached => {
      const networkFetch = fetch(req)
        .then(res => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
