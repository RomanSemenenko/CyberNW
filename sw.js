const CACHE_NAME = 'cybernw-v9';
const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './training.css',
  './training.js',
  './data/training/cybersec_goit_b1_b2.json',
  './data/training.json',
  './assets/brand/icon-512.png',
  './assets/brand/icon-192.png',
  './assets/brand/apple-touch-icon.png',
  './assets/brand/favicon-16.png',
  './assets/brand/favicon-32.png',
  './assets/brand/logo-mark.png',
  './manifest.json',
  './assets/icon.svg'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(
        STATIC_ASSETS.map((asset) =>
          cache.add(asset).catch(() => null)
        )
      )
    )
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  // Only cache same-origin requests; skip third-party images and APIs
  if (url.origin !== self.location.origin) return;

  const isDataJson = /\/data\/.+\.json$/.test(url.pathname);
  const cacheKey = isDataJson ? new Request(url.origin + url.pathname) : event.request;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(cacheKey, clone));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(cacheKey);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        return Response.error();
      })
  );
});
