/* CropMate Service Worker — Network-First for HTML/version.json so updates appear immediately */
const CACHE_NAME = 'cropmate-v4.8';
const PRECACHE_ASSETS = [
  './',
  './index.html',
  './styles.css?v=4.8',
  './manifest.json',
  './assets/icon.png',
  './assets/favicon.png',
  './assets/logo-full.png',
  './vendor/pdf-lib.min.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/qrcode.js',
  './vendor/THIRD_PARTY_NOTICES.txt',
  './js/detect.js?v=4.8',
  './js/caption.js?v=4.8',
  './js/engine.js?v=4.8',
  './js/grid.js?v=4.8',
  './js/app.js?v=4.8',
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
  // Never intercept cross-origin requests (e.g. Cloudflare Web Analytics) or APK downloads
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('.apk')) return;

  const isFreshDoc = req.mode === 'navigate'
    || url.pathname.endsWith('/')
    || url.pathname.endsWith('.html')
    || url.pathname.endsWith('/version.json');

  if (isFreshDoc) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then(res => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then(c => c || caches.match('./index.html')))
    );
    return;
  }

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
