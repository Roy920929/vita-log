const CACHE_NAME = 'vita-log-v2.0.0';

const APP_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './css/v2-themes.css',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/app.js',
  './js/models.js',
  './js/storage.js',
  './js/theme.js',
  './js/image.js',
  './js/gemini.js',
  './js/sync.js',
  './js/ui-helpers.js',
  './js/dialogs.js',
  './js/report.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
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
      )
    )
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

  // Binary .shortcut downloads: strictly Network-Only so users NEVER get a stale cached shortcut
  if (/\.shortcut$/i.test(url.pathname)) {
    event.respondWith(fetch(request, { cache: 'no-store' }));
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
