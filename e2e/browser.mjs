// Kleiner Testaufbau ohne Abhängigkeiten: liefert dist/ unter einem Unterpfad wie bei
// GitHub Pages aus und steuert Chrome über das DevTools-Protokoll.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const PFAD = '/zoopfad-le/';
const TYP = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain' };
const warte = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** fremd: Adresse eines schon laufenden Servers statt dist/. */
export async function starte(fremd) {
  const ordner = await mkdtemp(join(tmpdir(), 'zoopfad-'));
  const site = join(ordner, 'site');
  if (!fremd) await cp(new URL('../dist', import.meta.url), site, { recursive: true });
  const server = createServer(async (q, r) => {
    const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    try {
      if (!p.startsWith(PFAD)) throw new Error('außerhalb');
      const datei = join(site, normalize('/' + (p.slice(PFAD.length) || 'index.html')));
      const inhalt = await readFile(datei);
      r.writeHead(200, { 'content-type': TYP[extname(datei)] ?? 'application/octet-stream', 'cache-control': 'max-age=600' }).end(inhalt);
    } catch { r.writeHead(404).end(); }
  });
  // Auch Verbindungen ohne Anfrage merken: closeAllConnections() lässt sie offen, close() wartete dann ewig.
  const verbindungen = new Set();
  server.on('connection', (v) => { verbindungen.add(v); v.on('close', () => verbindungen.delete(v)); });
  const trenne = () => { server.close(); for (const v of verbindungen) v.destroy(); };
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  const herkunft = fremd ? new URL(fremd).origin : `http://localhost:${port}`, url = fremd ?? herkunft + PFAD;

  const profil = join(ordner, 'profil');
  const chrome = spawn(process.env.CHROME ?? 'google-chrome', ['--headless=new', '--enable-unsafe-swiftshader', '--no-first-run',
    `--user-data-dir=${profil}`, '--remote-debugging-port=0', ...(process.env.CHROME_FLAGS?.split(' ') ?? []), 'about:blank'], { stdio: 'ignore' });
  let startfehler = null;
  chrome.on('error', (f) => { startfehler = f; });
  const beende = async () => {
    if (chrome.exitCode === null && chrome.signalCode === null && !startfehler) { chrome.kill(); await once(chrome, 'exit'); }
    trenne();
    await rm(ordner, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };

  try {
    let seite;
    for (let i = 0; i < 150 && !seite; i++) {
      if (startfehler) throw startfehler;
      await warte(100);
      try {
        const [debug] = (await readFile(join(profil, 'DevToolsActivePort'), 'utf8')).split('\n');
        seite = (await (await fetch(`http://127.0.0.1:${debug}/json`)).json()).find((x) => x.type === 'page');
      } catch { /* Chrome startet noch */ }
    }
    if (!seite) throw new Error('Chrome antwortet nicht');
    const ws = new WebSocket(seite.webSocketDebuggerUrl);
    await once(ws, 'open');
    let nr = 0;
    const offen = new Map(), ereignisse = [];
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (!d.id) { ereignisse.push(d); return; }
      if (!offen.has(d.id)) return;
      const { ok, nein } = offen.get(d.id);
      if (d.error) nein(new Error(d.error.message)); else ok(d.result);
    };
    // Chrome beantwortet Befehle nicht, deren Seite inzwischen gewechselt hat. Ohne Frist hinge der Test.
    const sende = (method, params = {}, frist = 10000) => new Promise((ok, nein) => {
      const id = ++nr;
      const uhr = setTimeout(() => { offen.delete(id); nein(new Error(`Keine Antwort auf ${method} ${params.expression ?? ''}`)); }, frist);
      const ende = (f) => (x) => { clearTimeout(uhr); offen.delete(id); f(x); };
      offen.set(id, { ok: ende(ok), nein: ende(nein) });
      ws.send(JSON.stringify({ id, method, params }));
    });
    const js = async (expression, frist) => {
      const r = await sende('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, frist);
      if (r.exceptionDetails) throw new Error(`${expression}: ${r.exceptionDetails.exception?.description}`);
      return r.result.value;
    };
    const bis = async (bedingung, ms = 15000) => {
      for (const ende = Date.now() + ms; Date.now() < ende; await warte(50)) if (await js(bedingung, 2000).catch(() => false)) return;
      throw new Error(`Nicht eingetreten: ${bedingung}\nBedienfeld: ${await js("document.getElementById('feld')?.innerText")}`);
    };
    for (const d of ['Runtime', 'Network', 'Page', 'Log']) await sende(`${d}.enable`);
    await sende('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: true });
    await sende('Emulation.setTouchEmulationEnabled', { enabled: true });
    // Feste Sprache und Uhr (20 Uhr, keine Termine mehr), damit nichts von Tageszeit und Rechner abhängt.
    let uhrSkript;
    const stelleUhr = async (iso) => {
      if (uhrSkript) await sende('Page.removeScriptToEvaluateOnNewDocument', { identifier: uhrSkript });
      ({ identifier: uhrSkript } = await sende('Page.addScriptToEvaluateOnNewDocument', { source: `Date.now = () => ${Date.parse(iso)};` }));
    };
    await stelleUhr('2026-12-26T20:00:00+01:00');
    const sprache = (l) => sende('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(navigator, 'language', { get: () => '${l}' });` });
    await sprache('de-DE');

    // Jeder Test beginnt ohne Start, Ziel und Ausschnitt vom vorigen. Mit weiter() bleibt alles wie nach einem Neustart der App.
    const ohneStand = "try { const g = JSON.parse(localStorage.getItem('zoopfad')); if (g?.stand) { delete g.stand; if (Object.keys(g).some((k) => k !== 'tag')) localStorage.setItem('zoopfad', JSON.stringify(g)); else localStorage.removeItem('zoopfad'); } } catch {}";
    const lade = async (zusatz, frisch) => {
      const { identifier } = frisch ? await sende('Page.addScriptToEvaluateOnNewDocument', { source: ohneStand }) : {};
      await sende('Page.navigate', { url: url + zusatz });
      await bis("location.pathname !== 'blank' && !!document.querySelector('#karte canvas')");
      if (identifier) await sende('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    };
    const text = (id) => js(`document.getElementById('${id}').innerText`);
    const klick = (id) => js(`document.getElementById('${id}').click()`);
    const tippe = async (x, y) => {
      for (const type of ['mousePressed', 'mouseReleased']) await sende('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    };
    const ziehe = async ([x, y], [dx, dy]) => {
      const maus = (type, a, b) => sende('Input.dispatchMouseEvent', { type, x: a, y: b, button: 'left', buttons: 1, clickCount: 1 });
      await maus('mousePressed', x, y);
      for (let i = 1; i <= 5; i++) await maus('mouseMoved', x + (dx * i) / 5, y + (dy * i) / 5);
      await maus('mouseReleased', x + dx, y + dy);
    };
    // Lage eines Eintrags in der Startansicht: aus der Zoogrenze gerechnet wie fitBounds, mit 12 Pixeln Rand.
    const ort = async (passt) => {
      const lies = async (d) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
      const [{ grenze, flaechen }, { einrichtungen }] = await Promise.all(['karte', 'einrichtungen'].map(lies));
      const y = (lat) => -Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)), x = (lon) => (lon * Math.PI) / 180;
      const [xs, ys] = [grenze.map((p) => x(p[0])), grenze.map((p) => y(p[1]))];
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const r = await js("(() => { const r = document.getElementById('karte').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()");
      const k = Math.min((r[2] - 24) / (x1 - x0), (r[3] - 24) / (y1 - y0));
      // Kennung einer Einrichtung oder, mit Komma getrennt, die Tiere eines Geheges.
      const e = einrichtungen.find((x) => x.id === passt);
      const ring = e ? [[e.orte[0].lon, e.orte[0].lat]] : flaechen.features.find((f) => f.properties.tiere?.join() === passt)?.geometry.coordinates[0];
      if (!ring) return null;
      const [lon, lat] = [0, 1].map((i) => { const w = ring.map((q) => q[i]); return (Math.min(...w) + Math.max(...w)) / 2; });
      return [r[0] + r[2] / 2 + (x(lon) - (x0 + x1) / 2) * k, r[1] + r[3] / 2 + (y(lat) - (y0 + y1) / 2) * k];
    };
    return {
      stelleUhr, sprache, ort, ziehe, tippe, url, herkunft, sende, js, bis, text, klick, beende,
      oeffne: (zusatz = '') => lade(zusatz, true),
      weiter: (zusatz = '') => lade(zusatz, false),
      waehle: async (seite, eingabe) => {
        await klick(seite);
        await sende('Input.insertText', { text: eingabe });
        await js("document.getElementById('suchform').requestSubmit()");
      },
      schreibe: async (datei, aendere) => { const p = join(site, datei); await writeFile(p, aendere(await readFile(p, 'utf8'))); },
      serverAus: async () => { const zu = once(server, 'close'); trenne(); await zu; },
      serverAn: async () => { server.listen(port, '127.0.0.1'); await once(server, 'listening'); },
      fremdeAnfragen: () => ereignisse.filter((e) => e.method === 'Network.requestWillBeSent').map((e) => e.params.request.url).filter((u) => /^(https?|wss?):/.test(u) && !u.startsWith(url)),
      fehler: () => ereignisse.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error')).slice(0, 3)
        .map((e) => e.params.exceptionDetails?.exception?.description ?? JSON.stringify(e.params).slice(0, 400)),
    };
  } catch (f) { await beende(); throw f; }
}
