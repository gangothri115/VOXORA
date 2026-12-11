// VOXORA service worker. Network-first for static app shell only;
// authentication screens, query-parameterized URLs, API, and WebSocket traffic are never cached.
const CACHE = 'voxora-cache-v7';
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


// Generic opt-in incoming-call notifications. Clicking opens the app only;
// answering always requires the user to interact with the in-app call prompt.
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch {}
  const options = {
    body: 'Incoming call. Open VOXORA to respond.',
    icon: '/icon-192.png',
    badge: '/voxora-icon.svg',
    tag: 'voxora-incoming-call',
    renotify: true,
    data: { url: '/dashboard' },
  };
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.some(client => client.visibilityState === 'visible')) return;
    await self.registration.showNotification('VOXORA', options);
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const target = new URL('/dashboard', self.location.origin).href;
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
