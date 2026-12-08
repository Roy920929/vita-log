const CACHE_NAME = 'vita-log-pwa-v3.3';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/models.js',
  './js/storage.js',
  './js/image.js',
  './js/gemini.js',
  './js/sync.js',
  './js/ui-helpers.js',
  './js/dialogs.js',
  './js/report.js'
];

// Optional static assets (e.g. cloud-signed iOS shortcut) that must NOT block SW install if missing
const OPTIONAL_ASSETS = [
  './assets/VITA同步.shortcut'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await Promise.all(
        APP_SHELL_ASSETS.map((asset) =>
          fetch(asset, { cache: 'no-cache' })
            .then((resp) => {
              if (resp && resp.ok) {
                return cache.put(asset, resp);
              }
              return cache.add(asset);
            })
            .catch(() => cache.add(asset))
        )
      );
      await Promise.allSettled(
        OPTIONAL_ASSETS.map(async (asset) => {
          try {
            const resp = await fetch(asset, { cache: 'no-cache' });
            if (resp && resp.ok) {
              await cache.put(asset, resp.clone());
            }
          } catch {
            // Gracefully skip if signed shortcut file has not been generated yet
          }
        })
      );
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache external API calls (e.g. Gemini API)
  if (url.origin !== self.location.origin) {
    return;
  }

  // Binary .shortcut downloads: ALWAYS pass directly to network (never treat as HTML navigation!)
  if (/\.shortcut$/i.test(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' }).catch(() => caches.match(request))
    );
    return;
  }

  // Navigation requests: network first (bypassing HTTP cache) with offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', clone));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // App code & styles (.js, .css, .webmanifest): network first so iOS PWA always runs latest version when online
  const isCodeOrStyle = /\.(?:js|css|webmanifest)$/i.test(url.pathname);
  if (isCodeOrStyle) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Icons & static media: cache first with background refresh
  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
