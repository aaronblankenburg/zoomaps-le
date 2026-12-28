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
    assert.ok(!await visible('details') && await visible('groups') && !await visible('go') && await visible('where-to'));
    await b.click('panel-open');
    assert.ok(await visible('details') && await visible('unofficial') && await visible('legal'));
    assert.ok(await share() > 0.9);
    await b.click('panel-close');
    assert.ok(!await visible('details'));
  });

  await t.test('Pull the bar up and down in three steps', async () => {
    const height = () => b.js("document.getElementById('details').offsetHeight"), settled = () => new Promise((ok) => setTimeout(ok, 350));
    const top = () => b.js("document.getElementById('details').getBoundingClientRect().top");
    // Slowly by a good third of the screen: half. Then further: everything.
    await b.touch([[190, 755]], [[190, 540]], { hold: 150 });
    await settled();
    const half = await height();
    assert.ok(await visible('details') && half > 220 && half < 290, `${half}`);
    await b.touch([[190, await top() + 20]], [[190, 200]], { hold: 150 });
    await settled();
    const full = await height();
    assert.ok(full > half + 50, `${half} ${full}`);
    // A quick swipe down goes one step, a second one closes.
    await b.touch([[190, await top() + 20]], [[190, await top() + 90]], { steps: 3 });
    await settled();
    assert.ok(Math.abs(await height() - half) < 3, `${await height()}`);
    await b.touch([[190, await top() + 20]], [[190, await top() + 90]], { steps: 3 });
    await settled();
    assert.ok(!await visible('details'));
    // The buttons still work and open everything.
    await b.click('panel-open');
    assert.ok(Math.abs(await height() - full) < 3);
    await b.click('panel-close');
  });

  await t.test('Turn and tilt with two fingers, the compass turns back', async () => {
    assert.ok(!await visible('compass'));
    await b.touch([[130, 400], [260, 400]], [[195, 330], [195, 470]]);
    await b.waitFor("document.getElementById('compass').checkVisibility()");
    assert.match(await b.js("document.querySelector('#compass svg').style.transform"), /rotate\(-?[1-9]/);
    await new Promise((ok) => setTimeout(ok, 700));
    await b.click('compass');
    await b.waitFor("document.getElementById('compass').hidden");
    await new Promise((ok) => setTimeout(ok, 500));
    await b.touch([[150, 450], [240, 450]], [[150, 330], [240, 330]]);
    await b.waitFor("!document.getElementById('compass').hidden");
    await new Promise((ok) => setTimeout(ok, 700));
    await b.click('compass');
    await b.waitFor("document.getElementById('compass').hidden");
  });

  await t.test('Filters swipe sideways and step back while the map moves', async () => {
    const shade = () => b.js("Number(getComputedStyle(document.getElementById('top-bar')).opacity)");
    await b.touch([[200, 400]], [[200, 330]], { release: false });
    await b.waitFor("Number(getComputedStyle(document.getElementById('top-bar')).opacity) === 0");
    await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await b.waitFor("Number(getComputedStyle(document.getElementById('top-bar')).opacity) === 1");
    assert.equal(await shade(), 1);
    await b.touch([[350, 35]], [[80, 35]]);
    await b.waitFor("document.getElementById('top-bar').scrollLeft > 100");
    await b.js("document.getElementById('top-bar').scrollLeft = 0");
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth'));
  });

  await t.test('Press the map for longer: pin as target or start, kept after a restart', async () => {
    await b.openPage();
    await new Promise((ok) => setTimeout(ok, 800));
    const [x, y] = await b.place('kiwara-lodge');
    await b.touch([[x, y]], undefined, { hold: 750 });
    assert.ok(await visible('card'));
    assert.match(await b.text('card'), /Punkt auf der Karte/);
    assert.ok(await visible('card-start') && !await visible('card-tour') && !await visible('card-info'));
    await b.click('card-start');
    assert.match(await b.text('start'), /Punkt auf der Karte/);
    await b.choose('target', 'koala');
    const there = await b.text('compact');
    assert.match(there, /\d+ Min\./);
    await b.next();
    assert.equal(await b.text('compact'), there);
    // A short touch sets no pin.
    await b.click('clear-target');
    await b.touch([[x, y]]);
    await new Promise((ok) => setTimeout(ok, 700));
    assert.doesNotMatch(await b.text('card-name'), /Punkt auf der Karte/);
    await b.openPage();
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
    await tapUntil(...await b.place('gondwanaland'), "document.getElementById('card').innerText.includes('Gondwanaland')");
    // Tapping only shows the card, the route comes with its button.
    assert.ok(!(await b.text('target')).includes('Gondwanaland') && !await visible('compact'));
    await b.click('card-tour');
    assert.match(await b.text('card-tour'), /In der Tour/);
    await b.click('card-tour');
    await b.click('card-close');
    assert.ok(!await visible('card') && await visible('compact'));
    await tapUntil(...await b.place('gondwanaland'), "document.getElementById('card').innerText.includes('Gondwanaland')");
    // Swiping down closes it as well.
    const cardTop = await b.js("document.getElementById('card').getBoundingClientRect().top");
    await b.touch([[190, cardTop + 30]], [[190, cardTop + 110]]);
    assert.ok(!await visible('card'));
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
    for (let i = 0; i < 40 && !(await b.text('card')).includes('Kiwara-Lodge'); i++) { await b.tap(...p); await new Promise((ok) => setTimeout(ok, 150)); }
    await b.click('card-route');
    assert.match(await b.text('target'), /Kiwara-Lodge/);
    assert.ok(!await visible('card'));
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
    await notice('Die Route beginnt am Eingang');
    assert.match(await b.text('start'), /Eingang/);
    assert.match(await b.text('result'), /Min\./);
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
    // A second tap changes to the 3D view, its button leads back and the map keeps following.
    await b.click('me');
    await b.waitFor("document.body.classList.contains('first-person')");
    await b.waitFor("!!document.getElementById('map').dataset.heading");
    await b.click('perspective');
    await b.waitFor("!document.body.classList.contains('first-person')");
    assert.equal(await following(), 'true');
    await b.waitFor(centred);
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
      await b.choose('start', 'eingang');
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
