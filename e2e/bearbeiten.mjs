// Bearbeitungsmodus im Entwicklungsserver, auf einer Kopie des Projekts. Die echten Daten bleiben unberührt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { starte } from './browser.mjs';
import { haversine } from '../src/lib/geo.ts';

const projekt = fileURLToPath(new URL('..', import.meta.url));

test('Orte bearbeiten', async (t) => {
  const kopie = await mkdtemp(join(tmpdir(), 'zoopfad-dev-'));
  let server, b;
  t.after(async () => { await b?.beende(); await server?.close(); await rm(kopie, { recursive: true, force: true }); });
  for (const d of ['src', 'scripts', 'data', 'public', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts']) await cp(join(projekt, d), join(kopie, d), { recursive: true });
  await symlink(join(projekt, 'node_modules'), join(kopie, 'node_modules'));
  server = await createServer({ root: kopie, configFile: join(kopie, 'vite.config.ts'), cacheDir: join(kopie, '.vite'), logLevel: 'error', server: { port: 0, host: 'localhost', fs: { strict: false } } });
  await server.listen();
  b = await starte(server.resolvedUrls.local[0]);
  await b.oeffne();

  const lies = async (id, art = 'tiere') => JSON.parse(await readFile(join(kopie, `data/${art}.json`), 'utf8'))[art].find((x) => x.id === id);
  const fertig = (text = 'gespeichert.') => b.bis(`!document.body.classList.contains('speichert') && document.getElementById('orte-meldung').innerText.includes('${text}')`);
  const waehle = async (id) => {
    const mittig = `(() => { const m = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const k = m(document.getElementById('karte')); return [...document.querySelectorAll('[data-id="${id}"]')].some((e) => { const p = m(e); return Math.hypot(p[0] - k[0], p[1] - k[1]) < 2; }); })()`;
    // Direkt nach dem Öffnen kann das Einpassen des ganzen Zoos die Fahrt zum Tier abbrechen, dann noch einmal wählen.
    for (let i = 0; i < 6; i++) {
      await b.js(`(() => { const w = document.getElementById('orte-wahl'); w.value = '${id}'; w.onchange(); })()`);
      await new Promise((ok) => setTimeout(ok, 900));
      if (await b.js(mittig)) return;
    }
    assert.fail(`${id} kommt nicht in die Kartenmitte`);
  };
  const mitte = (wahl) => b.js(`(() => { const r = document.querySelector('${wahl}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const bearbeite = async () => { await b.bis("!!document.getElementById('orte-auf')"); await b.klick('orte-auf'); };

  await t.test('Alle Tiere sind als Abzeichen da', async () => {
    await bearbeite();
    const { tiere } = JSON.parse(await readFile(join(kopie, 'data/tiere.json'), 'utf8'));
    const da = await b.js("[...new Set([...document.querySelectorAll('.ort-marke')].map((x) => x.dataset.id))]");
    assert.deepEqual(tiere.map((x) => x.id).filter((id) => id !== 'gondwanaland' && !da.includes(id)), []);
  });

  await t.test('Tier ziehen speichert Ort und neuen Sichtpunkt, Rückgängig stellt alles wieder her', async () => {
    const vorher = await lies('wellensittich');
    const alt = vorher.orte?.[0] ?? vorher.sichtpunkte[0];
    await waehle('wellensittich');
    // Der Sichtpunkt liegt hier genau auf dem Tier, deshalb am Rand des Abzeichens greifen.
    await b.js("document.querySelectorAll('.sicht-marke').forEach((x) => { x.style.pointerEvents = 'none'; })");
    await b.ziehe(await mitte('[data-id="wellensittich"]'), [0, 175]);
    await fertig();
    const neu = await lies('wellensittich');
    const [o] = neu.orte, [s] = neu.sichtpunkte;
    const weg = haversine([o.lon, o.lat], [alt.lon, alt.lat]);
    assert.ok(weg > 25 && weg < 200 && o.lat < alt.lat, `${weg} m`);
    assert.ok(o.hand && s.hand && !o.geprueft);
    assert.notDeepEqual(s, vorher.sichtpunkte[0]);
    assert.ok(!neu.hinweis.includes('nur ungefähr'));
    await b.klick('orte-zurueck');
    await b.bis("document.getElementById('orte-zurueck').disabled && !document.body.classList.contains('speichert')");
    assert.deepEqual(await lies('wellensittich'), vorher);
  });

  await t.test('Platz in der Halle ziehen, Haken setzen', async () => {
    const vorher = await lies('faultier');
    await waehle('faultier');
    await b.ziehe(await mitte('[data-id="faultier"]'), [40, 0]);
    await fertig();
    const neu = await lies('faultier');
    assert.ok(neu.orte[0].lon > vorher.orte[0].lon);
    assert.equal(neu.sichtpunkte.length, vorher.sichtpunkte.length);
    await b.klick('orte-geprueft');
    await b.bis("document.getElementById('orte-geprueft').checked && !document.getElementById('orte-feld').inert");
    assert.equal((await lies('faultier')).orte[0].geprueft, true);
  });

  await t.test('Sichtpunkt ziehen rastet auf dem Weg ein, hinzufügen und löschen', async () => {
    const vorher = await lies('koala');
    await waehle('koala');
    await b.ziehe(await mitte('.sicht-marke'), [-30, -20]);
    await fertig();
    const neu = await lies('koala');
    assert.equal(neu.sichtpunkte.length, vorher.sichtpunkte.length);
    assert.ok(neu.sichtpunkte[0].hand);
    assert.deepEqual(neu.orte, vorher.orte);
    await b.js("document.getElementById('orte-meldung').textContent = ''");
    await b.klick('orte-dazu');
    await fertig();
    assert.equal((await lies('koala')).sichtpunkte.length, neu.sichtpunkte.length + 1);
    await b.js("document.getElementById('orte-meldung').textContent = ''; document.querySelectorAll('.sicht-marke')[1].click()");
    await b.klick('orte-weg');
    await fertig();
    assert.deepEqual((await lies('koala')).sichtpunkte, neu.sichtpunkte);
  });

  await t.test('Sichtpunkte hinzufügen, egal welcher markiert ist', async () => {
    const vorher = await lies('koala'), n = vorher.sichtpunkte.length;
    await waehle('koala');
    for (let i = 1; i <= 3; i++) {
      // Immer der erste ist markiert, und die Karte bleibt stehen.
      await b.js("document.getElementById('orte-meldung').textContent = ''; document.querySelector('.sicht-marke').click()");
      await b.klick('orte-dazu');
      await fertig();
      const { sichtpunkte: s } = await lies('koala');
      assert.equal(s.length, n + i);
      assert.deepEqual(s.slice(0, n), vorher.sichtpunkte);
      assert.ok(s.every((x, j) => s.every((y, k) => j === k || haversine([x.lon, x.lat], [y.lon, y.lat]) >= 3.5)));
      assert.equal(await b.js("document.querySelector('.sicht-marke.gewaehlt').dataset.text"), String(n + i));
    }
    for (let i = 3; i > 0; i--) { await b.js("document.getElementById('orte-meldung').textContent = ''"); await b.klick('orte-zurueck'); await fertig(); }
    assert.deepEqual(await lies('koala'), vorher);
  });

  await t.test('Orte einblenden und ziehen', async () => {
    const sichtbar = () => b.js("[...document.querySelectorAll('.ort-marke.eckig')].filter((x) => !x.hidden).length");
    await waehle('koala');
    assert.equal(await sichtbar(), 0);
    await b.js("document.querySelector('[data-gruppe=\"Toiletten (WC)\"]').click()");
    assert.equal(await sichtbar(), 10);
    const vorher = await lies('toilette-am-eingang', 'einrichtungen');
    await waehle('toilette-am-eingang');
    await b.js("document.getElementById('orte-meldung').textContent = ''; document.querySelectorAll('.sicht-marke').forEach((x) => { x.style.pointerEvents = 'none'; })");
    await b.ziehe(await mitte('[data-id="toilette-am-eingang"]'), [-60, 40]);
    await fertig();
    const neu = await lies('toilette-am-eingang', 'einrichtungen');
    assert.ok(neu.orte[0].hand && neu.orte[0].lon < vorher.orte[0].lon);
    assert.equal(neu.sichtpunkte.length, 1);
    assert.equal(neu.art, 'wc');
    assert.equal(neu.bereich, undefined);
  });

  await t.test('Luftbild ein- und ausblenden, nur auf Wunsch', async () => {
    // Ohne echte Anfrage an den Landesdienst; geprüft wird nur, dass die Karte sie stellt.
    await b.sende('Network.setBlockedURLs', { urls: ['*geodienste.sachsen.de*'] });
    assert.deepEqual(b.fremdeAnfragen(), []);
    await b.klick('luftbild');
    assert.match(await b.text('quelle'), /GeoSN, dl-de\/by-2-0/);
    for (let i = 0; i < 60 && !b.fremdeAnfragen().length; i++) await new Promise((ok) => setTimeout(ok, 50));
    const anfragen = b.fremdeAnfragen();
    assert.ok(anfragen.length && anfragen.every((u) => u.startsWith('https://geodienste.sachsen.de/') && /BBOX=[\d.]+,/.test(u)), anfragen[0]);
    await b.klick('luftbild');
    assert.doesNotMatch(await b.text('quelle'), /GeoSN/);
  });

  await t.test('Außerhalb des Zoos wird abgelehnt, fremde Formulare auch', async () => {
    const vorher = await lies('koala');
    const sende = (typ, inhalt) => b.js(`fetch('/__ort', { method: 'POST', headers: { 'content-type': '${typ}' }, body: JSON.stringify(${JSON.stringify(inhalt)}) }).then(async (r) => [r.status, await r.text()])`);
    const orte = [{ lat: 51.3, lon: 12.3, neu: true }];
    assert.deepEqual(await sende('application/json', { id: 'koala', orte }), [400, 'Der Punkt liegt außerhalb des Zoos']);
    assert.equal((await sende('text/plain', { id: 'koala', orte }))[0], 405);
    assert.deepEqual(await lies('koala'), vorher);
  });

  await t.test('Nach „Fertig“ zeigt die App den neuen Stand', async () => {
    const { orte: [o] } = await lies('faultier');
    await b.js('window.alt = true');
    await b.klick('orte-fertig');
    await b.bis("!window.alt && !!document.querySelector('#karte canvas')");
    await bearbeite();
    await waehle('faultier');
    assert.equal(await b.js("document.getElementById('orte-geprueft').checked"), true);
    const karte = JSON.parse(await readFile(join(kopie, 'data/karte.json'), 'utf8'));
    assert.deepEqual(karte.punkte.features.find((f) => f.properties.tiere?.includes('faultier')).geometry.coordinates, [o.lon, o.lat]);
    // Die Ablehnungen aus dem vorigen Test meldet Chrome selbst als Netzfehler.
    assert.deepEqual(b.fehler().filter((f) => !/__ort|geodienste|ERR_BLOCKED|Failed to fetch/.test(f)), []);
  });
});
