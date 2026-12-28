// Service worker: keeps the app working offline on gigs.
// Strategy: answer from the cache right away, fetch a fresh copy in the background
// ("stale while revalidate"). New versions arrive with the next start of the app.
// Songs and setlists are not here – they live in the browser database (IndexedDB).

const CACHE = 'qna-app-v11';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/db.js',
  'js/util.js',
  'js/settings.js',
  'js/library.js',
  'js/setlists.js',
  'js/live.js',
  'js/chords.js',
  'js/sheet.js',
  'js/notes.js',
  'js/gigs.js',
  'js/paste.js',
  'js/repertoire.js',
  'js/suggest.js',
  'js/stats.js',
  'js/merge.js',
  'js/todo.js',
  'js/livetimes.js',
  'js/probe.js',
  'js/version.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (new URL(req.url).pathname.endsWith('/version.json')) return;   // always ask the server (version check)
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    // no-cache: always ask GitHub whether the file changed (otherwise the browser may
    // keep an old copy for up to 10 minutes and the update arrives one start later)
    const fresh = fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
      .catch(() => null);
    if (cached) {
      event.waitUntil(fresh);   // update in the background
      return cached;
    }
    return (await fresh) || cache.match('index.html') || Response.error();
  })());
});
