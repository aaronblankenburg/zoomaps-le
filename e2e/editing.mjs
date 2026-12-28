// Edit mode in the dev server, run on a copy of the project. The real data stays untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { startBrowser } from './browser.mjs';
import { haversine } from '../src/lib/geo.ts';

const project = fileURLToPath(new URL('..', import.meta.url));

test('Edit places', async (t) => {
  const copy = await mkdtemp(join(tmpdir(), 'zoomaps-dev-'));
  let server, b;
  t.after(async () => { await b?.shutDown(); await server?.close(); await rm(copy, { recursive: true, force: true }); });
  for (const d of ['src', 'scripts', 'data', 'public', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts']) await cp(join(project, d), join(copy, d), { recursive: true });
  await symlink(join(project, 'node_modules'), join(copy, 'node_modules'));
  server = await createServer({ root: copy, configFile: join(copy, 'vite.config.ts'), cacheDir: join(copy, '.vite'), logLevel: 'error', server: { port: 0, host: 'localhost', fs: { strict: false } } });
  await server.listen();
  b = await startBrowser(server.resolvedUrls.local[0]);
  await b.openPage();

  const readJson = async (id, kind = 'animals') => JSON.parse(await readFile(join(copy, `data/${kind}.json`), 'utf8'))[kind].find((x) => x.id === id);
  const done = (text = 'gespeichert.') => b.waitFor(`!document.body.classList.contains('saving') && document.getElementById('places-message').innerText.includes('${text}')`);
  const choose = async (id) => {
    const centred = `(() => { const m = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const k = m(document.getElementById('map')); return [...document.querySelectorAll('[data-id="${id}"]')].some((e) => { const p = m(e); return Math.hypot(p[0] - k[0], p[1] - k[1]) < 2; }); })()`;
    // Right after opening, fitting the whole zoo can interrupt the flight to the animal; choose it again then.
    for (let i = 0; i < 6; i++) {
      await b.js(`(() => { const w = document.getElementById('places-choice'); w.value = '${id}'; w.onchange(); })()`);
      await new Promise((ok) => setTimeout(ok, 900));
      if (await b.js(centred)) return;
    }
    assert.fail(`${id} does not reach the centre of the map`);
  };
  const centre = (choice) => b.js(`(() => { const r = document.querySelector('${choice}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  const edit = async () => { await b.waitFor("!!document.getElementById('places-open')"); await b.click('places-open'); };

  await t.test('All animals appear as badges', async () => {
    await edit();
    const { animals } = JSON.parse(await readFile(join(copy, 'data/animals.json'), 'utf8'));
    const shownIds = await b.js("[...new Set([...document.querySelectorAll('.place-pin')].map((x) => x.dataset.id))]");
    assert.deepEqual(animals.map((x) => x.id).filter((id) => id !== 'gondwanaland' && !shownIds.includes(id)), []);
  });

  await t.test('Dragging an animal saves its place and a new viewpoint, undo restores everything', async () => {
    const previous = await readJson('wellensittich');
    const old = previous.places?.[0] ?? previous.viewpoints[0];
    await choose('wellensittich');
    // The viewpoint sits exactly on the animal here, so grab the badge at its edge.
    await b.js("document.querySelectorAll('.viewpoint-pin').forEach((x) => { x.style.pointerEvents = 'none'; })");
    await b.drag(await centre('[data-id="wellensittich"]'), [0, 175]);
    await done();
    const fresh = await readJson('wellensittich');
    const [o] = fresh.places, [s] = fresh.viewpoints;
    const path = haversine([o.lon, o.lat], [old.lon, old.lat]);
    assert.ok(path > 25 && path < 200 && o.lat < old.lat, `${path} m`);
    assert.ok(o.hand && s.hand && !o.verified);
    assert.notDeepEqual(s, previous.viewpoints[0]);
    assert.ok(!fresh.hint.includes('nur ungefähr'));
    await b.click('places-undo');
    await b.waitFor("document.getElementById('places-undo').disabled && !document.body.classList.contains('saving')");
    assert.deepEqual(await readJson('wellensittich'), previous);
  });

  await t.test('Drag a spot inside the hall, tick the checkbox', async () => {
    const previous = await readJson('faultier');
    await choose('faultier');
    await b.drag(await centre('[data-id="faultier"]'), [40, 0]);
    await done();
    const fresh = await readJson('faultier');
    assert.ok(fresh.places[0].lon > previous.places[0].lon);
    assert.equal(fresh.viewpoints.length, previous.viewpoints.length);
    await b.click('places-verified');
    await b.waitFor("document.getElementById('places-verified').checked && !document.getElementById('places-panel').inert");
    assert.equal((await readJson('faultier')).places[0].verified, true);
  });

  await t.test('Dragging a viewpoint snaps it to the path, add and delete', async () => {
    const previous = await readJson('koala');
    await choose('koala');
    await b.drag(await centre('.viewpoint-pin'), [-30, -20]);
    await done();
    const fresh = await readJson('koala');
    assert.equal(fresh.viewpoints.length, previous.viewpoints.length);
    assert.ok(fresh.viewpoints[0].hand);
    assert.deepEqual(fresh.places, previous.places);
    await b.js("document.getElementById('places-message').textContent = ''");
    await b.click('places-add');
    await done();
    assert.equal((await readJson('koala')).viewpoints.length, fresh.viewpoints.length + 1);
    await b.js("document.getElementById('places-message').textContent = ''; document.querySelectorAll('.viewpoint-pin')[1].click()");
    await b.click('places-remove');
    await done();
    assert.deepEqual((await readJson('koala')).viewpoints, fresh.viewpoints);
  });

  await t.test('Add viewpoints no matter which one is selected', async () => {
    const previous = await readJson('koala'), n = previous.viewpoints.length;
    await choose('koala');
    for (let i = 1; i <= 3; i++) {
      // The first one is always selected, and the map stays put.
      await b.js("document.getElementById('places-message').textContent = ''; document.querySelector('.viewpoint-pin').click()");
      await b.click('places-add');
      await done();
      const { viewpoints: s } = await readJson('koala');
      assert.equal(s.length, n + i);
      assert.deepEqual(s.slice(0, n), previous.viewpoints);
      assert.ok(s.every((x, j) => s.every((y, k) => j === k || haversine([x.lon, x.lat], [y.lon, y.lat]) >= 3.5)));
      assert.equal(await b.js("document.querySelector('.viewpoint-pin.selected').dataset.text"), String(n + i));
    }
    for (let i = 3; i > 0; i--) { await b.js("document.getElementById('places-message').textContent = ''"); await b.click('places-undo'); await done(); }
    assert.deepEqual(await readJson('koala'), previous);
  });

  await t.test('Show and drag places', async () => {
    const visible = () => b.js("[...document.querySelectorAll('.place-pin.square')].filter((x) => !x.hidden).length");
    await choose('koala');
    assert.equal(await visible(), 0);
    await b.js("document.querySelector('[data-group=\"Toiletten (WC)\"]').click()");
    assert.equal(await visible(), 10);
    const previous = await readJson('toilette-am-eingang', 'facilities');
    await choose('toilette-am-eingang');
    await b.js("document.getElementById('places-message').textContent = ''; document.querySelectorAll('.viewpoint-pin').forEach((x) => { x.style.pointerEvents = 'none'; })");
    await b.drag(await centre('[data-id="toilette-am-eingang"]'), [-60, 40]);
    await done();
    const fresh = await readJson('toilette-am-eingang', 'facilities');
    assert.ok(fresh.places[0].hand && fresh.places[0].lon < previous.places[0].lon);
    assert.equal(fresh.viewpoints.length, 1);
    assert.equal(fresh.kind, 'wc');
    assert.equal(fresh.zone, undefined);
  });

  await t.test('Aerial image on and off, only on request', async () => {
    // No real request to the state survey; this only checks that the map makes one.
    await b.send('Network.setBlockedURLs', { urls: ['*geodienste.sachsen.de*'] });
    assert.deepEqual(b.foreignRequests(), []);
    await b.click('aerial');
    assert.match(await b.text('attribution'), /GeoSN, dl-de\/by-2-0/);
    for (let i = 0; i < 60 && !b.foreignRequests().length; i++) await new Promise((ok) => setTimeout(ok, 50));
    const requests = b.foreignRequests();
    assert.ok(requests.length && requests.every((u) => u.startsWith('https://geodienste.sachsen.de/') && /BBOX=[\d.]+,/.test(u)), requests[0]);
    await b.click('aerial');
    assert.doesNotMatch(await b.text('attribution'), /GeoSN/);
  });

  await t.test('Positions outside the zoo are rejected, foreign forms too', async () => {
    const previous = await readJson('koala');
    const send = (type, content) => b.js(`fetch('/__place', { method: 'POST', headers: { 'content-type': '${type}' }, body: JSON.stringify(${JSON.stringify(content)}) }).then(async (r) => [r.status, await r.text()])`);
    const places = [{ lat: 51.3, lon: 12.3, fresh: true }];
    assert.deepEqual(await send('application/json', { id: 'koala', places }), [400, 'Der Punkt liegt außerhalb des Zoos']);
    assert.equal((await send('text/plain', { id: 'koala', places }))[0], 405);
    assert.deepEqual(await readJson('koala'), previous);
  });

  await t.test('After "Fertig" the app shows the new state', async () => {
    const { places: [o] } = await readJson('faultier');
    await b.js('window.old = true');
    await b.click('places-done');
    await b.waitFor("!window.old && !!document.querySelector('#map canvas')");
    await edit();
    await choose('faultier');
    assert.equal(await b.js("document.getElementById('places-verified').checked"), true);
    const map = JSON.parse(await readFile(join(copy, 'data/map.json'), 'utf8'));
    assert.deepEqual(map.points.features.find((f) => f.properties.animals?.includes('faultier')).geometry.coordinates, [o.lon, o.lat]);
    // Chrome itself reports the refusals from the previous test as network errors.
    assert.deepEqual(b.errors().filter((f) => !/__place|geodienste|ERR_BLOCKED|Failed to fetch/.test(f)), []);
  });
});
