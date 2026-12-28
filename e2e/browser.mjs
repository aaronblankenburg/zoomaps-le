// Small test harness without dependencies: serves dist/ below a subpath like
// GitHub Pages and drives Chrome through the DevTools protocol.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const PATHNAME = '/zoomaps-le/';
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** externalUrl: address of a server that is already running, instead of dist/. */
export async function startBrowser(externalUrl) {
  const profileFolder = await mkdtemp(join(tmpdir(), 'zoomaps-'));
  const site = join(profileFolder, 'site');
  if (!externalUrl) await cp(new URL('../dist', import.meta.url), site, { recursive: true });
  const server = createServer(async (q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    try {
      if (!p.startsWith(PATHNAME)) throw new Error('außerhalb');
      const file = join(site, normalize('/' + (p.slice(PATHNAME.length) || 'index.html')));
      const content = await readFile(file);
      r.writeHead(200, { 'content-type': TYPE[extname(file)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(content);
    } catch { r.writeHead(404).end(); }
  });
  // Track connections without a request too: closeAllConnections() leaves them open and close() would wait forever.
  const connections = new Set();
  server.on('connection', (v) => { connections.add(v); v.on('close', () => connections.delete(v)); });
  const dropConnections = () => { server.close(); for (const v of connections) v.destroy(); };
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const origin = externalUrl ? new URL(externalUrl).origin : `http://localhost:${port}`, url = externalUrl ?? origin + PATHNAME;

  const profile = join(profileFolder, 'profile');
  const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--enable-unsafe-swiftshader', '--no-first-run',
    `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...(process.env.CHROME_FLAGS?.split(' ') ?? []), 'about:blank'], { stdio: 'ignore' });
  let startError = null;
  chrome.on('error', (f) => { startError = f; });
  const shutDown = async () => {
    if (chrome.exitCode === null && chrome.signalCode === null && !startError) { chrome.kill(); await once(chrome, 'exit'); }
    dropConnections();
    await rm(profileFolder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };

  try {
    let page;
    for (let i = 0; i < 150 && !page; i++) {
      if (startError) throw startError;
      await wait(100);
      try {
        const [debug] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
        page = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((x) => x.type === 'page');
      } catch { /* Chrome is still starting */ }
    }
    if (!page) throw new Error('Chrome does not respond');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await once(ws, 'open');
    let index = 0;
    const pending = new Map(), eventNames = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (!d.id) { eventNames.push(d); return; }
      if (!pending.has(d.id)) return;
      const { ok, fail } = pending.get(d.id);
      if (d.error) fail(new Error(d.error.message)); else ok(d.result);
    };
    // Chrome does not answer commands whose page has changed in the meantime. Without a time limit the test would hang.
    const send = (method, params = {}, timeLimit = 10000) => new Promise((ok, fail) => {
      const id = ++index;
      const timer = setTimeout(() => { pending.delete(id); fail(new Error(`No response to ${method} ${params.expression ?? ''}`)); }, timeLimit);
      const end = (f) => (x) => { clearTimeout(timer); pending.delete(id); f(x); };
      pending.set(id, { ok: end(ok), fail: end(fail) });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const js = async (expression, timeLimit) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeLimit);
      if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description}`);
      return r.result.value;
    };
    const waitFor = async (condition, ms = 15000) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (await js(condition, 2000).catch(() => false)) return;
      throw new Error(`Did not happen: ${condition}\nPanel: ${await js("document.getElementById('panel')?.innerText")}`);
    };
    for (const d of ['Runtime', 'Network', 'Page', 'Log']) await send(`${d}.enable`);
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true });
    // Fixed language and clock (8 pm, no sessions left) so that nothing depends on the time of day or the machine.
    let clockScript;
    const setClock = async (iso) => {
      if (clockScript) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: clockScript });
      ({ identifier: clockScript } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `Date.now = () => ${Date.parse(iso)};` }));
    };
    await setClock('2026-12-26T20:00:00+01:00');
    const language = (l) => send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'language', { get: () => '${l}' });` });
    await language('de-DE');

    // Every test starts without start, target and viewport from the previous one. With next() everything stays as after an app restart.
    const withoutState = "try { const g = JSON.parse(localStorage.getItem('zoopfad-le')); if (g?.snapshot) { delete g.snapshot; if (Object.keys(g).some((k) => k !== 'day')) localStorage.setItem('zoopfad-le', JSON.stringify(g)); else localStorage.removeItem('zoopfad-le'); } } catch {}";
    const load = async (extra, fresh) => {
      const { identifier } = fresh ? await send('Page.addScriptToEvaluateOnNewDocument', { source: withoutState }) : {};
      await send('Page.navigate', { url: url + extra });
      await waitFor("location.pathname !== 'blank' && !!document.querySelector('#map canvas')");
      if (identifier) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    };
    const text = (id) => js(`document.getElementById('${id}').innerText`);
    const click = (id) => js(`document.getElementById('${id}').click()`);
    const tap = async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    };
    const drag = async ([x, y], [dx, dy]) => {
      const mouse = (type, a, b) => send('Input.dispatchMouseEvent', { type, x: a, y: b, button: 'left', buttons: 1, clickCount: 1 });
      await mouse('mousePressed', x, y);
      for (let i = 1; i <= 5; i++) await mouse('mouseMoved', x + (dx * i) / 5, y + (dy * i) / 5);
      await mouse('mouseReleased', x + dx, y + dy);
    };
    /** Moves fingers from one list of points to another. hold: rest before letting go. */
    const touch = async (from, to = from, { steps = 8, hold = 0, release = true } = {}) => {
      const send1 = (type, points) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
      await send1('touchStart', from);
      for (let i = 1; i <= steps && to !== from; i++) { await send1('touchMove', from.map(([x, y], k) => [x + (to[k][0] - x) * i / steps, y + (to[k][1] - y) * i / steps])); await wait(16); }
      if (hold) await wait(hold);
      if (release) await send1('touchEnd', []);
    };
    // Position of an entry in the initial view: computed from the zoo boundary like fitBounds, with a margin of 12 pixels.
    const place = async (matches) => {
      const readJson = async (d) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
      const [{ boundary, areas }, { facilities }] = await Promise.all(['map', 'facilities'].map(readJson));
      const y = (lat) => -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), x = (lon) => (lon * Math.PI) / 180;
      const [xs, ys] = [boundary.map((p) => x(p[0])), boundary.map((p) => y(p[1]))];
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const r = await js("(() => { const r = document.getElementById('map').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()");
      const k = Math.min((r[2] - 24) / (x1 - x0), (r[3] - 24) / (y1 - y0));
      // Id of a facility or, separated by commas, the animals of one enclosure.
      const e = facilities.find((x) => x.id === matches);
      const ring = e ? [[e.places[0].lon, e.places[0].lat]] : areas.features.find((f) => f.properties.animals?.join() === matches)?.geometry.coordinates[0];
      if (!ring) return null;
      const [lon, lat] = [0, 1].map((i) => { const w = ring.map((q) => q[i]); return (Math.min(...w) + Math.max(...w)) / 2; });
      return [r[0] + r[2] / 2 + (x(lon) - (x0 + x1) / 2) * k, r[1] + r[3] / 2 + (y(lat) - (y0 + y1) / 2) * k];
    };
    return {
      setClock, language, place, drag, touch, tap, url, origin, send, js, waitFor, text, click, shutDown,
      openPage: (extra = '') => load(extra, true),
      next: (extra = '') => load(extra, false),
      choose: async (page, input) => {
        await click(page);
        await send('Input.insertText', { text: input });
        await js("document.getElementById('search-form').requestSubmit()");
      },
      editFile: async (file, applyChange) => { const p = join(site, file); await writeFile(p, applyChange(await readFile(p, 'utf8'))); },
      stopServer: async () => { const serverClosed = once(server, 'close'); dropConnections(); await serverClosed; },
      startServer: async () => { server.listen(port, '127.0.0.1'); await once(server, 'listening'); },
      foreignRequests: () => eventNames.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url).filter((u) => /^(https?|wss?):/.test(u) && !u.startsWith(url)),
      errors: () => eventNames.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error')).slice(0, 3)
        .map((e) => e.params.exceptionDetails?.exception?.description ?? JSON.stringify(e.params).slice(0, 400)),
    };
  } catch (f) { await shutDown(); throw f; }
}
