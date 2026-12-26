/** Meldet den Service Worker an und zeigt an, wenn eine neue Version bereitliegt. */
export function starteOffline(hinweis: HTMLElement, knopf: HTMLButtonElement) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Relativ zur Seite: Der Geltungsbereich ist damit genau der Unterpfad von GitHub Pages.
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).then((reg) => {
    const pruefe = () => { if (reg.waiting && navigator.serviceWorker.controller) hinweis.hidden = false; };
    pruefe();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', pruefe));
    // Eine installierte PWA bleibt oft tagelang offen.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    let geklickt = false;
    knopf.addEventListener('click', () => { geklickt = true; reg.waiting?.postMessage('uebernehmen'); });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (geklickt) location.reload(); });
  }).catch((f: unknown) => console.error('Offline-Modus nicht verfügbar', f));
}
