const CACHE_NAME = 'studyflow-vntu-v16-prod';
const SHELL_ASSETS = [
  './',
  './index.html',
  './css/styles.css?v=16',
  './js/config.js?v=16',
  './js/app.js?v=16',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // Never cache API or health endpoints (prevents stale/cross-session data on GitHub Pages)
  if (url.pathname.includes('/api/') || url.pathname.endsWith('/health') || url.origin !== self.location.origin) {
    return;
  }

  // Network-first for static app shell so new GitHub Pages deploys appear immediately
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
