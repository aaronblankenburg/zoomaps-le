import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser.mjs';

test('Controls in phone format', { timeout: 90_000 }, async (t) => {
  const b = await startBrowser();
  t.after(b.shutDown);
  await b.openPage();

  const share = () => b.js("document.getElementById('map').offsetHeight / innerHeight");
  const visible = (id) => b.js(`document.getElementById('${id}').checkVisibility()`);

  await t.test('Map fills the screen, panel and places open and close', async () => {
    assert.ok(await share() > 0.9, `${await share()}`);
    assert.ok(!await visible('details') && !await visible('groups') && !await visible('go') && await visible('where-to'));
    await b.click('panel-open');
    assert.ok(await visible('details') && await visible('unofficial') && await visible('legal'));
    assert.ok(await share() > 0.9);
    await b.click('panel-close');
    assert.ok(!await visible('details'));
    await b.click('groups-toggle');
    assert.ok(await visible('groups'));
    await b.click('groups-toggle');
    assert.ok(!await visible('groups'));
  });

  await t.test('Tap an animal on the map', async () => {
    // The badges only appear after drawing, hence several attempts.
    const tapUntil = async (x, y, done) => {
      for (let i = 0; i < 40; i++) {
        await b.tap(x, y);
        await new Promise((ok) => setTimeout(ok, 150));
        if (await b.js(done)) return;
      }
      assert.fail(`Tapping at ${x},${y} had no effect: ${await b.text('target')}`);
    };
    await tapUntil(...await b.place('gondwanaland'), "document.getElementById('target').innerText.includes('Gondwanaland')");
    // Only while both stand in the same enclosure and have not been moved separately.
    const enclosure = await b.place('guanako,nandu');
    if (!enclosure) return;
    // In the overview other symbols cover this one: zoom in right there with the mouse wheel.
    // It sits in the centre of the area, not at the mean of its corners: tap around until it is hit.
    const searchIsOpen = () => b.js("document.getElementById('search').open"), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    for (let i = 0; i < 3; i++) { await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: enclosure[0], y: enclosure[1], deltaX: 0, deltaY: -400 }); await wait(400); }
    for (let i = 0; i < 24 && !await searchIsOpen(); i++) { const r = 10 * Math.ceil(i / 8), w = i * Math.PI / 4; await b.tap(enclosure[0] + r * Math.cos(w), enclosure[1] + r * Math.sin(w)); await wait(400); }
    assert.ok(await searchIsOpen());
    assert.deepEqual(await b.js("[...document.querySelectorAll('#hits button span')].map((x) => x.innerText)"), ['Guanako', 'Nandu']);
    await b.click('search-close');
  });

  await t.test('Search, route and swap', async () => {
    await b.click('start');
    await b.send('Input.insertText', { text: 'loe' });
    assert.equal(await b.js("document.querySelector('#hits button span').innerText"), 'Löwe');
    await b.click('search-close');
    await b.choose('start', 'löwe');
    await b.choose('target', 'koala');
    assert.match(await b.text('compact'), /\d+ Min\. · \d+ m\s+[^]*Koala/);
    assert.ok(await share() > 0.85, `${await share()}`);
    const outward = await b.text('result');
    assert.match(outward, /\d+ Min\.\s+\d+ m/);
    await b.click('swap');
    assert.match(await b.text('start'), /Koala/);
    assert.match(await b.text('target'), /Löwe/);
  });

  await t.test('Navigation to an animal in Gondwanaland and inside the hall', async () => {
    const metres = async (from, to) => {
      await b.choose('start', from);
      await b.choose('target', to);
      const t = await b.text('result');
      assert.match(t, /Min\./);
      return Number(t.match(/(\d+) m\b/)[1]);
    };
    const entranceId = await metres('koala', 'gondwanaland');
    assert.ok(await metres('koala', 'ozelot') > entranceId + 50);
    assert.match(await b.text('result'), /Halle Gondwanaland/);
    // The circular path is one-way.
    assert.ok(await metres('faultier', 'riesenotter') < await metres('riesenotter', 'faultier'));
    await b.click('target');
    assert.ok(await b.js("[...document.querySelectorAll('#hits button')].every((x) => x.disabled === x.innerText.includes('Standort fehlt'))"));
    await b.click('search-close');
  });

  await t.test('Show places, tap them and nearest toilet', async () => {
    const toggleGroup = (g) => b.js(`document.querySelector('[data-group="${g}"]').click()`);
    await b.openPage();
    await toggleGroup('Essen und Trinken');
    assert.equal(await b.js("document.querySelector('[data-group=\"Essen und Trinken\"]').getAttribute('aria-pressed')"), 'true');
    // Kiwara-Lodge in the initial view; it stands clear enough to be hit reliably.
    const p = await b.place('kiwara-lodge');
    for (let i = 0; i < 40 && !(await b.text('target')).includes('Kiwara-Lodge'); i++) { await b.tap(...p); await new Promise((ok) => setTimeout(ok, 150)); }
    assert.match(await b.text('target'), /Kiwara-Lodge/);
    await toggleGroup('Essen und Trinken');
    await b.choose('start', 'koala');
    await b.choose('target', 'nächste toi');
    assert.match(await b.text('target'), /Nächste Toilette/);
    const m = Number((await b.text('result')).match(/(\d+) m\b/)[1]);
    for (const w of ['toilette palm', 'toilette hac', 'toilette am ein']) {
      await b.choose('target', w);
      assert.ok(m <= Number((await b.text('result')).match(/(\d+) m\b/)[1]), w);
    }
  });

  await t.test('Wheelchair and pushchair: no stairs, hints, accessible toilets only', async () => {
    await b.choose('target', 'elefant');
    await b.click('step-free');
    assert.match(await b.text('result'), /Min\.[^]*Steigungen sind nicht erfasst/);
    assert.doesNotMatch(await b.text('result'), /über Treppen/);
    // There is a toilet at the entrance that the zoo map does not mark as wheelchair accessible.
    await b.choose('start', 'toilette am ein');
    await b.choose('target', 'nächste toi');
    const metresShown = Number((await b.text('result')).match(/(\d+) m\b/)?.[1]);
    assert.ok(metresShown > 20, `${metresShown}`);
    await b.click('step-free');
    assert.match(await b.text('result'), /schon da/);
  });

  const setPermission = (setting) => b.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: b.origin });
  const place = (latitude, longitude, accuracy) => b.send('Emulation.setGeolocationOverride', { latitude, longitude, accuracy });
  const gps = async () => { await b.click('start'); await b.js("document.querySelector('.gps button').click()"); };
  const notice = (s) => b.waitFor(`document.getElementById('notice').innerText.includes('${s}')`);

  await t.test('GPS: denied, outside, inaccurate, good', async () => {
    await setPermission('denied');
    await gps();
    await notice('nicht erlaubt');
    await setPermission('granted');
    await place(51.34, 12.38, 10);
    await gps();
    await notice('nicht im Zoo');
    await place(51.3505, 12.3683, 85);
    await gps();
    await notice('85 m genau');
    await place(51.3505, 12.3683, 14);
    await b.waitFor("document.getElementById('notice').hidden && document.getElementById('result').innerText.includes('Min.')");
  });

  await t.test('Position on the map: follow, let go, clear the target', async () => {
    const centred = `(() => { const m = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const i = document.querySelector('.pin.me'); if (!i) return false; const [p, k] = [m(i), m(document.getElementById('map'))]; return Math.hypot(p[0] - k[0], p[1] - k[1]) < 3; })()`;
    const following = () => b.js("document.getElementById('me').getAttribute('aria-pressed')");
    await b.click('clear-target');
    assert.ok(await visible('where-to'));
    await b.click('me');
    await b.waitFor(centred);
    await place(51.3498, 12.3695, 10);
    await b.waitFor(centred);
    assert.equal(await following(), 'true');
    await new Promise((ok) => setTimeout(ok, 700));
    await b.drag([150, 400], [60, 60]);
    assert.equal(await following(), 'false');
    assert.ok(await visible('overview'));
    // Already granted: on the next visit the position is there at once and becomes the start.
    await b.openPage('?fresh=3');
    await b.waitFor("!!document.querySelector('.pin.me')");
    await b.choose('target', 'koala');
    assert.match(await b.text('compact'), /\d+ Min\./);
    await b.click('clear-target');
  });

  await t.test('"Ganzer Zoo" stays even if GPS reports keep coming', async () => {
    for (const [name, lat, lon, exact] of [['außerhalb', 51.3, 12.3, 10], ['inaccurate', 51.3505, 12.3683, 90], ['im Zoo', 51.3505, 12.3683, 10]]) {
      await place(lat, lon, exact);
      await b.openPage(`?fresh=${encodeURIComponent(name)}`);
      await b.choose('start', 'haupteingang');
      await b.choose('target', 'koala');
      await b.waitFor("!document.getElementById('overview').hidden");
      await new Promise((ok) => setTimeout(ok, 800));
      await b.click('overview');
      for (let i = 1; i <= 4; i++) { await place(lat + i / 1e5, lon, exact); await new Promise((ok) => setTimeout(ok, 400)); }
      assert.ok(await b.js("document.getElementById('overview').hidden"), name);
    }
  });

  await t.test('Mandatory notices, no third parties, no cookies, no errors', async () => {
    assert.equal(await b.js("document.querySelector('#attribution a').href"), 'https://www.openstreetmap.org/copyright');
    assert.ok(await b.js("document.querySelector('#attribution span').checkVisibility() && document.querySelector('#attribution a').checkVisibility()"));
    assert.deepEqual(b.foreignRequests(), []);
    assert.equal(await b.js('document.cookie + sessionStorage.length'), '0');
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth'));
    assert.deepEqual(b.errors(), []);
  });
});
