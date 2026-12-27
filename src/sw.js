// Template. vite.config.ts fills in the file list and version during the build.
const FILES = /*FILES*/[];
const PREFIX = 'zoopfad-';
const CACHE = PREFIX + /*VERSION*/'';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((d) => new Request(d, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // Other projects under the same github.io address share the storage: only delete our own caches.
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => {
  // Pages of versions installed before the rename still send the old German word.
  if (e.data === 'apply-update' || e.data === 'uebernehmen') self.skipWaiting();
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const page = e.request.mode === 'navigate' && !/\.\w+$/.test(new URL(e.request.url).pathname);
    return (await c.match(page ? './' : e.request, { ignoreSearch: true })) ?? fetch(e.request);
    // An error in the cache must not block anything while there is a network.
  }).catch(() => fetch(e.request)));
});
