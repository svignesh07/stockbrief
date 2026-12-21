/* StockBrief service worker.
 *
 * - App shell and hashed build assets: cache-first (they never change under the same name).
 * - Navigations: network-first, falling back to the cached shell so the app opens offline.
 * - data/news-feed.json: NOT intercepted. The app keeps its own copy of collected news in
 *   localStorage; serving a stale file from here would make an offline refresh look successful.
 * - Everything else cross-origin (news sites, feeds) is NEVER intercepted or cached.
 *
 * It cannot and does not fetch news in the background when the app is closed.
 */
const VERSION = 'v1';
const CACHE = `stockbrief-${VERSION}`;
const SCOPE = self.registration.scope;
const SHELL = [SCOPE, SCOPE + 'index.html', SCOPE + 'manifest.json', SCOPE + 'icons/icon-192.png', SCOPE + 'icons/icon-512.png', SCOPE + 'icons/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('stockbrief-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'CACHE_URLS' || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((u) => typeof u === 'string' && u.startsWith(SCOPE.replace(/\/$/, '')));
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(urls.map((u) => cache.add(u))))
  );
});

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = (await cache.match(request, { ignoreSearch: true })) || (fallbackUrl && (await cache.match(fallbackUrl)));
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, SCOPE + 'index.html').catch(() => caches.match(SCOPE)));
    return;
  }
  if (url.pathname.endsWith('/data/news-feed.json')) return; // network only, see header comment
  if (url.pathname.startsWith(new URL(SCOPE).pathname)) {
    event.respondWith(cacheFirst(req).catch(() => caches.match(req)));
  }
});
