// Vorlage. Dateiliste und Version setzt vite.config.ts beim Build ein.
const DATEIEN = /*DATEIEN*/[];
const VORSILBE = 'zoopfad-';
const CACHE = VORSILBE + /*VERSION*/'';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(DATEIEN.map((d) => new Request(d, { cache: 'reload' })))));
});
self.addEventListener('activate', (e) => {
  // Andere Projekte unter derselben github.io-Adresse teilen sich den Speicher: nur eigene Caches löschen.
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(VORSILBE) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'uebernehmen') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const seite = e.request.mode === 'navigate' && !/\.\w+$/.test(new URL(e.request.url).pathname);
    return (await c.match(seite ? './' : e.request, { ignoreSearch: true })) ?? fetch(e.request);
    // Ein Fehler im Zwischenspeicher darf nichts verhindern, solange es Netz gibt.
  }).catch(() => fetch(e.request)));
});
