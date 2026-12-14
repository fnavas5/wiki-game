// Service worker: lets the game open from the home screen and keep working
// with a weak or missing connection.
//
// Strategy: network first, cache as a fallback. Players always get the latest
// game code and puzzle data when online (so a deploy or the weekly data
// refresh shows up straight away), and the last copy they loaded when not.
// Only this site's own files are cached: Wikipedia photos and summaries,
// /api/ calls and Vercel analytics always go to the network.
//
// Bump VERSION to throw away every old cached copy.
const VERSION = 'v1';
const CACHE = `people-puzzle-${VERSION}`;

// Saved on install, so the first offline open works even if the player
// never visited a page before going offline.
const CORE = [
  '/',
  '/style.css',
  '/tour.css',
  '/game.js',
  '/daily.js',
  '/tour.js',
  '/favicon.svg',
  '/icon-192.png',
  '/icon-512.png',
  '/apple-touch-icon.png',
  '/manifest.webmanifest',
  '/data/people.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== CACHE) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    } catch (err) {
      // Offline. Links like ./?tab=archive or ./?extra=… are the same page.
      const hit = await cache.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const home = await cache.match('/');
        if (home) return home;
      }
      throw err;
    }
  })());
});
