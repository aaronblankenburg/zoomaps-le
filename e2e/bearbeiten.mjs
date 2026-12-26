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
  const kopie = await mkdtemp(join(tmpdir(), 'tierpfad-dev-'));
  let server, b;
  t.after(async () => { await b?.beende(); await server?.close(); await rm(kopie, { recursive: true, force: true }); });
  for (const d of ['src', 'scripts', 'data', 'public', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts']) await cp(join(projekt, d), join(kopie, d), { recursive: true });
  await symlink(join(projekt, 'node_modules'), join(kopie, 'node_modules'));
  server = await createServer({ root: kopie, configFile: join(kopie, 'vite.config.ts'), cacheDir: join(kopie, '.vite'), logLevel: 'error', server: { port: 0, host: 'localhost', fs: { strict: false } } });
  await server.listen();
  b = await starte(server.resolvedUrls.local[0]);
  await b.oeffne();

  const lies = async (id) => JSON.parse(await readFile(join(kopie, 'data/tiere.json'), 'utf8')).tiere.find((x) => x.id === id);
  const fertig = (text = 'gespeichert.') => b.bis(`!document.body.classList.contains('speichert') && document.getElementById('orte-meldung').innerText.includes('${text}')`);
  const waehle = async (id) => {
    await b.js(`(() => { const w = document.getElementById('orte-wahl'); w.value = '${id}'; w.onchange(); })()`);
    // Bis die Kartenfahrt steht.
    let alt = '';
    for (;;) { const p = String(await mitte(`[data-id="${id}"]`)); if (p === alt) return; alt = p; await new Promise((ok) => setTimeout(ok, 200)); }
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
    await waehle('wellensittich');
    // Der Sichtpunkt liegt hier genau auf dem Tier, deshalb am Rand des Abzeichens greifen.
    await b.js("document.querySelectorAll('.sicht-marke').forEach((x) => { x.style.pointerEvents = 'none'; })");
    await b.ziehe(await mitte('[data-id="wellensittich"]'), [0, 160]);
    await fertig();
    const neu = await lies('wellensittich');
    const [o] = neu.orte, [s] = neu.sichtpunkte;
    const weg = haversine([o.lon, o.lat], [vorher.sichtpunkte[0].lon, vorher.sichtpunkte[0].lat]);
    assert.ok(weg > 25 && weg < 200 && o.lat < vorher.sichtpunkte[0].lat, `${weg} m`);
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
    assert.deepEqual([neu.ziel, neu.sichtpunkte], ['gondwanaland', []]);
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
    assert.equal(neu.orte, undefined);
    await b.js("document.getElementById('orte-meldung').textContent = ''");
    await b.klick('orte-dazu');
    await fertig();
    assert.equal((await lies('koala')).sichtpunkte.length, neu.sichtpunkte.length + 1);
    await b.js("document.getElementById('orte-meldung').textContent = ''; document.querySelectorAll('.sicht-marke')[1].click()");
    await b.klick('orte-weg');
    await fertig();
    assert.deepEqual((await lies('koala')).sichtpunkte, neu.sichtpunkte);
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
    assert.deepEqual(b.fehler().filter((f) => !f.includes('__ort')), []);
  });
});
