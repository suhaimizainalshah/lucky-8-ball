// Lucky 8 Ball — sw.js
// Service worker: caches the whole app shell so the game installs on a
// phone and plays with no connection at all. Cache-first for same-origin
// GET requests; anything else goes to the network untouched.
// Bump CACHE_NAME whenever the shell files change.

const CACHE_NAME = 'lucky-8-ball-v1';

const APP_SHELL = [
  './',
  'index.html',
  'pool.html',
  'snooker.html',
  'practice.html',
  'styles.css',
  'manifest.webmanifest',
  'js/common.js',
  'js/physics.js',
  'js/ai.js',
  'js/pool.js',
  'js/snooker.js',
  'js/ui.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
    )).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // same-origin only
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return response;
      });
    }),
  );
});
