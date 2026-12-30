// LabPro Service Worker — zero-stale-cache auto-updating PWA.
// - Navigation (index.html): Network-First with cache: 'no-store' so every
//   new deploy is picked up immediately when online, with offline fallback.
// - Hashed assets (/assets/*) & static files: Cache-First + background refresh.
// - Never caches /api/ or /uploads/ or localhost agent calls.

const CACHE_NAME = 'labpro-shell-v1';
const SHELL_URLS = ['/', '/index.html', '/manifest.webmanifest', '/favicon.ico', '/login-lab.webp'];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_URLS).catch(() => {})),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;
  if (url.pathname === '/sw.js' || url.pathname === '/offline-routes.json') return;

  // HTML navigation: always try network first so new deploys load automatically.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/'))),
    );
    return;
  }

  // Static / hashed assets: serve from cache if present, else fetch and cache.
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      });
    }),
  );
});


self.addEventListener('message', event => {
  if (event.data?.type !== 'WARM_ROUTES') return;
  event.waitUntil((async () => {
    const manifest = await fetch('/offline-routes.json',{cache:'no-store'});
    if (!manifest.ok) return;
    const assets = await manifest.json();
    const cache = await caches.open(CACHE_NAME);
    for (const path of assets) {
      if (!/^assets\/[a-z0-9_.-]+\.(js|css)$/i.test(path)) continue;
      if (!await cache.match('/'+path)) await cache.add('/'+path);
    }
  })().catch(()=>{}));
});
