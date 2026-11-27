// One King One Crown: offline support.
// After the first visit the game opens instantly and solo games work with no signal (on the Tube, on a
// plane). Online play still needs the server; this only keeps the game's own files on the phone.
const CACHE = 'okoc-v1';
const FONTS = 'okoc-fonts-v1';

// The page lists the files it needs; cache the page and everything it loads from this site.
async function precache() {
  const c = await caches.open(CACHE);
  const res = await fetch('/', { cache: 'no-store' });
  if (!res.ok) return;
  const html = await res.clone().text();
  await c.put('/', res);
  const urls = new Set(['/socket.io/socket.io.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/favicon-48.png']);
  for (const m of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    const u = new URL(m[1], self.location.origin);
    if (u.origin === self.location.origin && !u.pathname.startsWith('/api/') && u.pathname !== '/') urls.add(u.pathname + u.search);
  }
  await Promise.all([...urls].map((u) => fetch(u, { cache: 'no-store' }).then((r) => (r.ok ? c.put(u, r) : null)).catch(() => null)));
}
self.addEventListener('install', (e) => { e.waitUntil(precache().catch(() => {}).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== FONTS).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), ms));

self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // fonts: keep a copy so the game looks right offline
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // live game traffic and server info always go to the server
  if (url.pathname.startsWith('/socket.io/') && url.pathname !== '/socket.io/socket.io.js') return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz' || url.pathname === '/sw.js') return;

  // the page itself: fresh from the server when it answers quickly, otherwise the saved copy
  // (so a sleeping server or no signal never means a blank screen); the saved copy is refreshed in the background
  if (req.mode === 'navigate') {
    const net = fetch(req).then(async (r) => { if (r.ok && url.pathname === '/') (await caches.open(CACHE)).put('/', r.clone()); return r; });
    e.waitUntil(net.catch(() => {}));
    e.respondWith(Promise.race([net, timeout(3500)]).catch(async () => (await caches.match('/')) || net));
    return;
  }
  // versioned files (?v=) never change: saved copy first. Everything else: saved copy now, refreshed for next time.
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(req);
    if (hit && url.searchParams.has('v')) return hit;
    const net = fetch(req).then((r) => {
      if (r.ok) {
        c.put(req, r.clone());
        // a new version of a file replaces the old one, so the cache doesn't grow with every update
        if (url.searchParams.has('v')) c.keys().then((ks) => ks.forEach((k) => { const ku = new URL(k.url); if (ku.pathname === url.pathname && ku.search !== url.search) c.delete(k); }));
      }
      return r;
    });
    if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
    return net;
  }));
});
