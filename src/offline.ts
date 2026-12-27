/** Registers the service worker and shows when a new version is ready. */
export function startOffline(hint: HTMLElement, button: HTMLButtonElement) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // Relative to the page: the scope is then exactly the subpath of GitHub Pages.
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).then((reg) => {
    const check = () => { if (reg.waiting && navigator.serviceWorker.controller) hint.hidden = false; };
    check();
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', check));
    // An installed PWA often stays open for days.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    let clicked = false;
    button.addEventListener('click', () => { clicked = true; reg.waiting?.postMessage('apply-update'); });
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (clicked) location.reload(); });
  }).catch((f: unknown) => console.error('Offline mode not available', f));
}
