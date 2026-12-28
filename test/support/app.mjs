// The app's page in a simulated browser. Clock, frames, position and map are controlled by the test.
import './hooks.mjs';
import { mock } from 'node:test';
import { readFileSync } from 'node:fs';
import { setImmediate as tick } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { Map as FakeMap, maps } from './maplibre.mjs';

const HTML = readFileSync(new URL('../../index.html', import.meta.url), 'utf8').replace(/<script type="module".*?<\/script>/, '').replace(/<link .*?>/g, '');
export const STORAGE_KEY = 'zoopfad-le';
/** A Tuesday in autumn, the zoo is open from 9 to 18. */
export const MORNING = '2026-10-06T09:30:00+02:00';
/** Right in front of the monkeys near the entrance. */
export const INSIDE = [12.3704, 51.3484];
export const OUTSIDE = [12.38, 51.34];

const define = (o, values) => { for (const [k, value] of Object.entries(values)) Object.defineProperty(o, k, { value, configurable: true, writable: true }); };

/**
 * saved: content of the storage. media: queries that match. geolocation: false = the browser has none.
 * permission: state of the location permission. env: Vite's variables. broken: map cannot be created.
 */
export function openPage({ now = MORNING, saved, language = 'de-DE', media = [], geolocation = true, secure = true, permission, env, sensors, wakeLock, serviceWorker, viewport = true, storage, broken = false } = {}) {
  // The clock is separate from the timers: jumping by hours must not fire every interval in between.
  let clock = Date.parse(now);
  Date.now = () => clock;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  if (env) Object.assign(globalThis.$env, env);
  const window = new Window({ url: 'https://example.org/zoomaps-le/', width: 390, height: 780 });
  window.document.write(HTML);
  const { document } = window, reloads = { count: 0 }, frames = [], watches = new Map();
  if (saved) window.localStorage.setItem(STORAGE_KEY, typeof saved === 'string' ? saved : JSON.stringify(saved));

  const view = viewport ? Object.assign(new window.EventTarget(), { height: 780, offsetTop: 0, scale: 1 }) : null;
  const matching = new Set(media);
  define(window, { visualViewport: view, matchMedia: (q) => ({ matches: matching.has(q), addEventListener() {} }) });
  define(window.location, { reload: () => { reloads.count++; } });
  define(window.navigator, {
    language, userActivation: { hasBeenActive: true }, vibrate: mock.fn(),
    permissions: permission ? { query: async () => { if (permission === 'error') throw new Error('unknown'); return { state: permission }; } } : undefined,
    wakeLock, ...(serviceWorker ? { serviceWorker } : {}),
  });
  if (!serviceWorker) delete Object.getPrototypeOf(window.navigator).serviceWorker;
  if (geolocation) define(window.navigator, { geolocation: { watchPosition: (ok, error) => { const id = watches.size + 1; watches.set(id, { ok, error, on: true }); return id; }, clearWatch: (id) => { watches.get(id).on = false; } } });
  else delete Object.getPrototypeOf(window.navigator).geolocation;
  define(window.HTMLImageElement.prototype, { async decode() { if (this.src.includes('broken')) throw new Error('broken'); } });
  const drawing = new Proxy({}, { get: (o, k) => (k === 'getImageData' ? (x, y, w, h) => ({ width: w, height: h }) : o[k] ?? (() => {})), set: (o, k, v) => { o[k] = v; return true; } });
  define(window.HTMLCanvasElement.prototype, { getContext: () => drawing });

  const names = ['document', 'location', 'localStorage', 'HTMLElement', 'HTMLImageElement', 'HTMLCanvasElement', 'Element', 'Node', 'NodeFilter', 'Event', 'KeyboardEvent', 'Image', 'CSS', 'screen', 'matchMedia', 'visualViewport'];
  define(globalThis, {
    window, navigator: window.navigator, ...Object.fromEntries(names.map((n) => [n, window[n]])),
    isSecureContext: secure, innerHeight: 780, scrollX: 0, scrollY: 0, scrollTo: mock.fn(() => { globalThis.scrollX = 0; globalThis.scrollY = 0; }),
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    requestAnimationFrame: (f) => frames.push(f), DeviceOrientationEvent: sensors,
  });
  // Missing in the simulated browser.
  define(globalThis, { Option: function Option(text, value) { return Object.assign(document.createElement('option'), { textContent: text, value }); } });
  if (storage) define(globalThis, { localStorage: storage });
  FakeMap.broken = broken;

  const $ = (id) => document.getElementById(id);
  const page = {
    window, document, view, matching, reloads, watches, frames, $,
    get map() { return maps.at(-1); },
    /** Lets pending imports and promises finish. */
    async settle(times = 30) { for (let i = 0; i < times; i++) await tick(); },
    async start() {
      await import('../../src/main.ts');
      await page.settle();
      if (page.map) page.map.finish();
      await page.settle();
      page.draw();
      return page;
    },
    draw(n = 1) { for (let i = 0; i < n; i++) for (const f of frames.splice(0)) f(performance.now()); },
    text: (id) => $(id).textContent.replace(/\s+/g, ' ').trim(),
    click: (id) => (typeof id === 'string' ? $(id) : id).click(),
    /** The button in a list whose text contains the name. */
    button: (box, name) => [...$(box).querySelectorAll('button')].find((b) => b.textContent.includes(name)),
    choose(side, name) { page.click(side); page.type('search-input', name); $('search-form').dispatchEvent(new window.Event('submit', { cancelable: true })); },
    type(id, value) { const e = typeof id === 'string' ? $(id) : id; e.value = value; e.dispatchEvent(new window.Event('input', { bubbles: true })); },
    check(id, on) { const e = typeof id === 'string' ? $(id) : id; e.checked = on; e.dispatchEvent(new window.Event('change', { bubbles: true })); },
    fire(target, name, values = {}) { const e = new window.Event(name, { bubbles: true, cancelable: true }); define(e, values); target.dispatchEvent(e); return e; },
    gps(point = INSIDE, accuracy = 8) { for (const w of watches.values()) if (w.on) w.ok({ coords: { longitude: point[0], latitude: point[1], accuracy } }); },
    gpsError(code) { for (const w of watches.values()) if (w.on) w.error({ code, PERMISSION_DENIED: 1 }); },
    tapMap(...animals) { page.map.features = animals.length ? [{ properties: { animals } }] : []; page.map.emit('click', { point: {}, lngLat: page.map.getCenter() }); },
    saved: () => JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null'),
    wait: (ms) => { clock += ms; mock.timers.tick(ms); },
    setTime: (iso) => { clock = Date.parse(iso); },
  };
  return page;
}
