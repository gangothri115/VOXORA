// VOXORA service worker. Network-first for static app shell only;
// authentication screens, query-parameterized URLs, API, and WebSocket traffic are never cached.
const CACHE = 'voxora-cache-v6';
const PRECACHE = ['/manifest.webmanifest', '/voxora-icon.svg'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('voxora-cache-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) return;
  if (request.headers.has('authorization')) return;

  const isAuthPage = url.pathname === '/authentication' || url.pathname === '/screens/authentication.html';

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok && !url.search && !isAuthPage) {
        const copy = response.clone();
        caches.open(CACHE).then(c => c.put(request, copy));
      }
      return response;
    }).catch(async () =>
      (await caches.match(request)) ||
      (request.mode === 'navigate' && !isAuthPage && (await caches.match('/'))) ||
      new Response('VOXORA is unavailable offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } })
    )
  );
});
