// Opens pages and files from this computer at once, and fetches the newest version behind them for the next time.
// Only this website's own public files are kept. Accounts, orders and everything else from the database never pass through here.
const store = 'bizconnect-files-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('bizconnect-files-') && name !== store) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || ['no-store', 'reload', 'no-cache'].includes(request.cache)) return;
  const page = request.mode === 'navigate';
  if (page ? !/(\/|\.html)$/.test(url.pathname) : !/\.(css|js|woff2|png|jpg|svg|ico)$/.test(url.pathname)) return;
  // A page is the same file whatever follows the question mark. Other files carry their version there.
  const key = page ? url.origin + url.pathname : url.href;
  const opened = caches.open(store), kept = opened.then(cache => cache.match(key));
  const fresh = (async () => {
    const response = await fetch(page ? key : request, page ? { cache: 'no-cache' } : {});
    if (!response.ok || response.redirected || response.type !== 'basic') return response;
    const cache = await opened, before = await kept, copy = response.clone();
    if (page && before) {
      const [old, now] = await Promise.all([before.clone().text(), response.clone().text()]);
      if (old !== now) { await cache.put(key, copy); (await self.clients.get(event.resultingClientId))?.postMessage('new-page'); return response; }
    }
    await cache.put(key, copy);
    // Older versions of the same file are not needed any more.
    if (!page && !before) for (const entry of await cache.keys()) { const other = new URL(entry.url); if (other.pathname === url.pathname && other.href !== url.href) await cache.delete(entry); }
    return response;
  })();
  event.respondWith(kept.then(response => response?.clone() ?? fresh.then(answer => answer.clone())));
  event.waitUntil(fresh.catch(() => {}));
});
