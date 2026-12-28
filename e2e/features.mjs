import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startBrowser } from './browser.mjs';

// The public version has no species per house, see scripts/species.mjs.
const { species } = JSON.parse(await readFile(new URL('../data/species.json', import.meta.url), 'utf8'));
const withHouses = species.some((a) => a.id !== a.target);

test('Sessions, nearby, tour, directions, contrast, English', { timeout: 240_000 }, async (t) => {
  const b = await startBrowser();
  t.after(b.shutDown);
  const list = () => b.text('list-content');
  const signs = (k) => b.js(`[...document.querySelectorAll('.sign.${k}')].map((x) => x.ariaLabel)`);
  const visible = (id) => b.js(`document.getElementById('${id}').checkVisibility()`);
  const row = (s) => b.js(`[...document.querySelectorAll('#list-content button.row')].find((x) => x.innerText.includes('${s}')).click()`);

  await t.test('Nothing is stored without a choice of one\'s own', async () => {
    await b.openPage();
    assert.equal(await b.js('localStorage.length'), 0);
    assert.match(await b.text('now'), /Fütterungen\s+Für heute vorbei/);
    assert.deepEqual(await signs('next'), []);
  });

  await t.test('Sessions at the current time on the map and in the list', async () => {
    await b.setClock('2026-12-26T14:05:00+01:00');
    await b.openPage();
    await b.waitFor("document.querySelectorAll('.sign').length === 5");
    assert.deepEqual((await signs('running')).sort(), ['Jetzt, Afrikanische Raubtiere, Kommentierung, Löwensavanne', 'Jetzt, Riesenotter, Fütterung + Kommentierung, Gondwanaland']);
    assert.deepEqual((await signs('next')).sort(), ['14:30, Pinguine, Kommentierung, Pinguinküste', '14:30, Schabrackentapir, Kommentierung, Gondwanaland']);
    assert.match(await b.text('now'), /Termine jetzt: Afrikanische Raubtiere, Riesenotter\s+14:30 Schabrackentapir, Pinguine/);
    assert.ok(await b.js("document.getElementById('now').getBoundingClientRect().right <= innerWidth"));
    await b.choose('start', 'haupteingang');
    await b.click('now');
    assert.match(await list(), /Gerade begonnen[^]*Als Nächstes[^]*in 25 Min\. · \d+ Min\. Weg[^]*Später[^]*Vorbei/);
    await row('Pinguine');
    assert.match(await b.text('target'), /Humboldtpinguin/);
    assert.match(await b.text('result'), /Heute hier: 14:30 Kommentierung/);
    await b.js("document.querySelector('.sign.running').click()");
    assert.match(await b.text('card'), /Löwe|Riesenotter/);
    assert.match(await b.text('card'), /\d+ Min\. ab Haupteingang/);
    await b.click('card-route');
    assert.match(await b.text('target'), /Löwe|Riesenotter/);
  });

  await t.test('Nearby, sorted by walking time', async () => {
    await b.click('nearby-open');
    const min = [...(await list()).split('Toiletten')[0].matchAll(/(\d+) Min\. Weg/g)].map((m) => Number(m[1]));
    assert.equal(min.length, 6);
    assert.deepEqual(min, min.toSorted((x, y) => x - y));
    await b.click('list-close');
  });

  await t.test('Encyclopedia: profile, house, search, go there, bookmark', async () => {
    const title = () => b.text('list-title');
    await b.choose('target', 'okapi');
    await b.waitFor("!document.getElementById('animal-info').hidden");
    // The animal image is the button: large enough and without shrinking the map.
    assert.ok(await b.js("(() => { const r = document.getElementById('animal-info').getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })()"));
    await b.click('animal-info');
    assert.equal(await title(), 'Okapi');
    assert.match(await list(), /Wusstest du\?[^]*Zunge[^]*Heimat[^]*Rote Liste\s+stark gefährdet[^]*Seite des Zoos/);
    assert.ok(await b.js("[...document.querySelectorAll('#list-content a')].every((a) => a.target === '_blank' && a.rel === 'noopener')"));
    await b.click('list-close');
    if (withHouses) {
      // House with many species, profile and back.
      await b.choose('target', 'fische');
      await b.click('animal-info');
      assert.equal(await title(), 'Aquarium');
      assert.match(await list(), /5\d Arten[^]*Fische[^]*Wirbellose/);
      await row('Korallen-Katzenhai');
      assert.equal(await title(), 'Korallen-Katzenhai');
      await b.js("document.querySelector('#list-content .bottom-bar [aria-label=Zurück]').click()");
      assert.equal(await title(), 'Aquarium');
      await b.click('list-close');
      // Minor species through the normal search: leads to its house.
      await b.choose('target', 'seepferd');
      assert.match(await b.text('target'), /Aquarium/);
    }
    // Encyclopedia: search, bookmark, go there.
    await b.click('encyclopedia-open');
    assert.match(await list(), /Gründer-Garten \(\d+\)[^]*Südamerika \(\d+\)/);
    await b.js("(() => { const e = document.querySelector('#list-content input'); e.value = 'koala'; e.dispatchEvent(new Event('input')); })()");
    await row('Koala');
    await b.js("document.querySelector('#list-content [aria-pressed]').click()");
    assert.equal(await b.js("JSON.parse(localStorage['zoopfad-le']).wishlist.length"), 1);
    assert.match(await list(), /✓ In der Tour/);
    await b.js("document.querySelector('#list-content [aria-pressed]').click()");
    await b.js("document.querySelector('#list-content .primary').click()");
    assert.match(await b.text('target'), /Koala/);
    assert.ok(!await b.js("document.getElementById('list').open"));
    await b.click('clear-target');
  });
  await t.test('Directions as text', async () => {
    await b.choose('target', 'okapi');
    await b.click('directions');
    assert.match(await list(), /Gehe \d+ m nach [^]*abbiegen[^]*Du bist am Ziel: Okapi/);
    await b.click('list-close');
  });

  await t.test('Tour: plan, next, reload, clear', async () => {
    await b.click('tour-open');
    // Alphabetical within each themed zone. The name is the first text of the row.
    const zones = await b.js("Object.values(Object.groupBy([...document.querySelectorAll('#list-content label')], (l) => [...document.querySelectorAll('#list-content li')].indexOf(l.closest('li')) - [...l.closest('li').parentElement.children].indexOf(l.closest('li')))).map((g) => g.map((l) => l.querySelector('.badge + span').firstChild.textContent))");
    assert.ok(zones.length >= 6 && zones.flat().length > 70);
    for (const l of zones) assert.deepEqual(l, [...l].sort((x, y) => x.localeCompare(y, 'de')));
    for (const id of ['okapi', 'koala', 'ozelot', 'riesenotter']) await b.js(`document.querySelector('#list-content input[value="${id}"]').click()`);
    assert.ok(await b.js("[...document.querySelectorAll('#list-content label')].every((l) => l.querySelector('.badge'))"));
    assert.match(await b.js("getComputedStyle(document.querySelector('input[value=okapi] + .badge')).backgroundImage"), /^url\("data:image\/svg/);
    // "Tour planen" is visible and tappable at every scroll position of the list.
    for (const scrollPos of [0, 900, 1e6]) assert.ok(await b.js(`(() => { document.getElementById('list-content').scrollTop = ${scrollPos}; const k = document.querySelector('#list-content .primary'), r = k.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === k; })()`), `${scrollPos}`);
    assert.match(await b.js("document.querySelector('#list-content .primary').innerText"), /Tour planen \(4\)/);
    await b.js("document.querySelector('#list-content .primary').click()");
    // Preview at 14:05: full track, walking time, length and closing time on 26 December.
    assert.ok(await visible('plan') && !await visible('compact'));
    assert.match(await b.text('plan-text'), /^\d+ Min\. · (\d,\d km|\d+ m)\s+Nur Gehzeit, bis zum Ausgang[^]*schließt heute um 17 Uhr\. Zum Anschauen bleiben etwa \d Std\./);
    assert.equal((await signs('stop')).length, 5);
    assert.ok(await b.js("!!document.querySelector('.pin.start') && !document.querySelector('.pin.target')"));
    assert.ok(await b.js("document.getElementById('plan-start').getBoundingClientRect().right < innerWidth - 5"));
    // The preview leaves room for the map too, and session signs do not cover the track.
    assert.ok(await b.js("document.getElementById('map').offsetHeight / innerHeight") > 0.7);
    assert.equal((await signs('running')).length, 0);
    // Different start, then reload: the preview stays.
    const previous = await b.text('plan-text');
    await b.choose('start', 'giraffe');
    assert.match(await b.text('plan-start'), /Giraffe/);
    assert.notEqual(await b.text('plan-text'), previous);
    // Tap an animal and return.
    await b.choose('target', 'zebra');
    assert.ok(!await visible('plan'));
    await b.click('go');
    assert.ok(await visible('plan'));
    await b.click('plan-go');
    assert.match(await b.text('compact'), /1\/4[^]*Gesehen, weiter/);
    assert.match(await b.text('tour'), /Ziel 1 von 4/);
    assert.ok(await b.js("!!document.querySelector('#tour .badge')"));
    assert.equal((await signs('stop')).length, 5);
    await b.click('go');
    assert.match(await b.text('tour'), /Ziel 2 von 4/);
    await b.openPage('?fresh=1');
    assert.match(await b.text('tour'), /Ziel 2 von 4[^]*Zurück zur Tour/);
    await b.click('tour-next');
    await b.click('tour-next');
    await b.click('tour-next');
    assert.match(await b.text('tour'), /Ziel 4 von 4[^]*Gesehen, weiter/);
    await b.click('tour-next');
    assert.match(await b.text('tour'), /Zum Ausgang\s*Tour beenden/);
    await b.click('tour-open');
    await b.js("document.querySelector('#list-content .secondary').click()");
    await b.click('list-close');
    assert.deepEqual(await b.js("['tour', 'wishlist'].filter((k) => k in JSON.parse(localStorage['zoopfad-le'] ?? '{}'))"), []);
    assert.ok(await b.js("document.getElementById('tour').hidden"));
  });

  await t.test('Tour: visited stops untick themselves, replanning only covers what is missing', async () => {
    const ticked = () => b.js("[...document.querySelectorAll('#list-content input:checked')].map((k) => k.value).sort()");
    const sequence = () => b.js("JSON.parse(localStorage['zoopfad-le']).tour.stops.map((h) => h[0])");
    await b.click('tour-open');
    for (const id of ['okapi', 'koala', 'ozelot', 'riesenotter']) await b.js(`document.querySelector('#list-content input[value="${id}"]').click()`);
    await b.js("document.querySelector('#list-content .primary').click()");
    await b.click('plan-go');
    const follow = await sequence();
    await b.click('go');
    await b.click('tour-open');
    assert.deepEqual(await ticked(), follow.slice(1, 4).sort());
    assert.match(await b.js(`document.querySelector('#list-content input[value="${follow[0]}"]').closest('label').innerText`), /heute gesehen/);
    // Jump ahead to the third stop: the skipped second one stays ticked and does not count as seen.
    await b.js("document.querySelectorAll('#list-content ul')[0].querySelectorAll('button')[2].click()");
    await b.click('go');
    await b.next('?half');
    await b.click('tour-open');
    assert.deepEqual(await ticked(), [follow[1], follow[3]].sort());
    assert.deepEqual(await b.js("[...document.querySelectorAll('#list-content ul')[0].children].map((x) => /gesehen/.test(x.innerText))"), [true, false, true, false, false]);
    // Tick one again to revisit it, then replan.
    await b.js(`document.querySelector('#list-content input[value="${follow[0]}"]').click()`);
    assert.match(await b.js("document.querySelector('#list-content .primary').innerText"), /neu planen \(3\)/);
    await b.js("document.querySelector('#list-content .primary').click()");
    assert.deepEqual((await sequence()).sort(), ['exit', follow[0], follow[1], follow[3]].sort());
    await b.click('plan-edit');
    await b.js("document.querySelector('#list-content .secondary').click()");
    await b.click('list-close');
    assert.deepEqual(await b.js("['tour', 'wishlist', 'seen'].filter((k) => k in JSON.parse(localStorage['zoopfad-le'] ?? '{}'))"), []);
    await b.openPage('?fresh=1b');
  });
  await t.test('Tour: "Gesehen, weiter" starts at the position, without GPS exactly at the old end pin', async () => {
    const setPermission = (setting) => b.send('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: b.origin });
    // Position of a pin in the overview relative to the map centre. The bar below varies in height with its text.
    const snap = async (m) => {
      const where = () => b.js(`(() => { const r = document.querySelector('.pin.${m}').getBoundingClientRect(); return [r.x + r.width / 2, ${m === 'target' ? 'r.bottom' : 'r.y + r.height / 2'} - document.getElementById('map').offsetHeight / 2]; })()`);
      // Even if the button is hidden: a long route shows almost the whole zoo, but at a different scale.
      await b.click('overview');
      // Only once the overview is reached and the map stands still.
      for (let i = 0, old = '', quiet = 0; i < 80 && quiet < 4; i++) {
        if (!await b.js("document.getElementById('overview').hidden")) await b.click('overview');
        await new Promise((ok) => setTimeout(ok, 150));
        const fresh = `${await where()}`;
        quiet = fresh === old && await b.js("document.getElementById('overview').hidden") ? quiet + 1 : 0;
        old = fresh;
      }
      return where();
    };
    await setPermission('denied');
    await b.openPage('?fresh=4');
    // Both have several viewpoints that lie far apart.
    await b.click('tour-open');
    for (const id of ['giraffe', 'asiatischer-elefant', 'okapi']) await b.js(`document.querySelector('#list-content input[value="${id}"]').click()`);
    await b.js("document.querySelector('#list-content .primary').click()");
    await b.click('plan-go');
    for (let i = 0; i < 2; i++) {
      const end = await snap('target');
      await b.click('go');
      const start = await snap('start');
      assert.ok(Math.hypot(end[0] - start[0], end[1] - start[1]) < 3, `${end} | ${start}`);
      assert.match(await b.text('start'), /Elefant|Giraffe|Okapi/);
      assert.ok(await b.js("document.getElementById('notice').hidden"));
    }
    // With GPS the position counts, even if the start was chosen by hand before.
    await setPermission('granted');
    await b.send('Emulation.setGeolocationOverride', { latitude: 51.3505, longitude: 12.3683, accuracy: 10 });
    await b.openPage('?fresh=5');
    await b.waitFor("!!document.querySelector('.pin.me')");
    await b.click('tour-open');
    // Two of the three are already seen and therefore unticked: tick them again.
    for (const id of ['giraffe', 'asiatischer-elefant', 'okapi']) await b.js(`(() => { const k = document.querySelector('#list-content input[value="${id}"]'); if (!k.checked) k.click(); })()`);
    await b.js("document.querySelector('#list-content .primary').click()");
    await b.click('plan-go');
    await b.choose('start', 'koala');
    assert.match(await b.text('start'), /Koala/);
    await b.click('go');
    assert.match(await b.text('start'), /Mein Standort/);
    assert.match(await b.text('compact'), /2\/3/);
    // Position too inaccurate: end pin. Accurate again: position.
    await b.send('Emulation.setGeolocationOverride', { latitude: 51.3505, longitude: 12.3683, accuracy: 150 });
    await b.waitFor("document.getElementById('notice').innerText.includes('150 m genau')");
    await b.click('go');
    assert.match(await b.text('start'), /Elefant|Giraffe|Okapi/);
    await b.send('Emulation.setGeolocationOverride', { latitude: 51.3506, longitude: 12.3684, accuracy: 8 });
    await b.waitFor("document.getElementById('start').innerText.includes('Mein Standort')");
    await b.click('tour-open');
    await b.js("document.querySelector('#list-content .secondary').click()");
    await b.click('list-close');
    await setPermission('denied');
    await b.openPage('?fresh=6');
  });

  await t.test('Tour against the opening hours: tight, not feasible, already closed, underway', async () => {
    const at = async (time, matches) => {
      await b.setClock(time);
      await b.openPage(`?fresh=${encodeURIComponent(time)}`);
      if (await b.js("document.getElementById('plan').hidden")) {
        await b.click('tour-open');
        for (const id of ['okapi', 'koala', 'ozelot', 'capybara', 'schuppentier']) await b.js(`(() => { const k = document.querySelector('#list-content input[value="${id}"]'); if (!k.checked) k.click(); })()`);
        await b.js("document.querySelector('#list-content .primary').click()");
      }
      await b.choose('start', 'haupteingang');
      assert.match(await b.text('plan-text'), matches, time);
    };
    await at('2026-12-30T12:00:00+01:00', /schließt heute um 17 Uhr\. Zum Anschauen/);
    await at('2026-12-30T16:10:00+01:00', /17 Uhr\. Das (wird knapp|ist nicht)/);
    await at('2026-12-31T14:50:00+01:00', /15 Uhr\. Das ist nicht zu schaffen: Selbst ohne Anschauen fehlen etwa/);
    assert.ok(await b.js("!!document.querySelector('#plan-text .warning')"));
    await at('2026-12-30T20:00:00+01:00', /für heute geschlossen\. Morgen ist von 9 bis 15 Uhr/);
    await at('2026-07-01T07:00:00+02:00', /heute von 9 bis 19 Uhr/);
    await at('2026-12-31T14:50:00+01:00', /nicht zu schaffen/);
    await b.click('plan-go');
    assert.match(await b.text('compact'), /Tour bis 15 Uhr nicht zu schaffen/);
    await b.click('tour-open');
    await b.js("document.querySelector('#list-content .secondary').click()");
    await b.click('list-close');
    await b.setClock('2026-12-26T14:05:00+01:00');
    await b.openPage('?fresh=7');
  });

  await t.test('Tour with sessions and exit', async () => {
    await b.setClock('2026-12-27T10:20:00+01:00');
    await b.openPage('?fresh=t');
    await b.click('tour-open');
    assert.match(await b.js("document.querySelector('input[value=riesenotter]').closest('label').innerText"), /Fütterung oder Kommentierung: 11:00, 14:00/);
    for (const id of ['riesenotter', 'okapi', 'schuppentier', 'kalifornischer-seeloewe']) await b.js(`document.querySelector('#list-content input[value="${id}"]').click()`);
    await b.js("document.querySelector('#list-content .primary').click()");
    const sequence = () => signs('stop');
    assert.match((await sequence()).at(-1), /Ausgang/);
    await b.click('with-sessions');
    const text = await b.text('plan-text');
    assert.match(text, /Termine: 10:30 Felsentribüne, 11:00 Riesenotter, 13:15 Schuppentier\./);
    assert.match(text, /Fertig gegen 1[3-5]:\d\d, der Zoo schließt um 17 Uhr/);
    assert.ok((await sequence()).some((x) => /Felsentribüne, Kalifornischer Seelöwe/.test(x)));
    // Without the tick the tour ends at the last animal.
    await b.click('to-exit');
    assert.ok(!(await sequence()).some((x) => /Ausgang/.test(x)));
    await b.click('to-exit');
    await b.click('plan-go');
    assert.match(await b.text('compact'), /10:30 Kommentierung · 1\/4 Felsentribüne/);
  });

  await t.test('App closed by the system: everything as before, empty the next day', async () => {
    await b.click('go');
    await b.js(`document.querySelector('[data-group^="Toil"]').click()`);
    const sees = () => b.js("[document.getElementById('compact').innerText, document.getElementById('start').innerText, document.querySelector('[data-group^=Toil]').ariaPressed].join('|')");
    const previous = await sees();
    assert.match(previous, /2\/4/);
    await b.next('?again');
    assert.equal(await sees(), previous);
    // Without a tour: target and moved viewport.
    await b.click('start-over');
    await b.waitFor("!!document.querySelector('#map canvas') && !document.getElementById('where-to').hidden && document.getElementById('summary').hidden");
    await b.choose('start', 'koala');
    await b.choose('target', 'okapi');
    await new Promise((ok) => setTimeout(ok, 1500));
    await b.drag([150, 400], [40, -120]);
    await new Promise((ok) => setTimeout(ok, 1200));
    const view = () => b.js("JSON.stringify(JSON.parse(localStorage['zoopfad-le']).snapshot.view.map((x) => x.toFixed(4)))");
    const old = await view();
    await b.next('?again2');
    await new Promise((ok) => setTimeout(ok, 1500));
    assert.match(await b.text('target'), /Okapi/);
    assert.equal(await view(), old);
    await b.setClock('2026-12-28T09:30:00+01:00');
    // The app kept running in the background overnight and is opened again in the morning.
    await b.js(`window.yesterday = true; Date.now = () => ${Date.parse('2026-12-28T09:30:00+01:00')}; document.querySelector('[data-group^="Toil"]').click(); document.dispatchEvent(new Event('visibilitychange'))`);
    await b.waitFor("!window.yesterday && !!document.querySelector('#map canvas')");
    assert.ok(await visible('where-to'));
    assert.deepEqual(await b.js("['tour', 'wishlist', 'snapshot', 'day'].filter((k) => k in JSON.parse(localStorage['zoopfad-le'] ?? '{}'))"), []);
    await b.click('to-exit'); await b.click('to-exit');
    await b.js("localStorage.clear()");
    await b.setClock('2026-12-26T14:05:00+01:00');
    await b.openPage('?fresh=8');
  });

  await t.test('Tour leads to the viewpoint that makes the whole track shortest', async () => {
    const metres = async () => Number((await b.text('result')).match(/(\d+) m\b/)[1]);
    await b.openPage('?fresh=b1');
    await b.js('localStorage.clear()');
    await b.next('?fresh=b2');
    // On its own the route leads to the nearest viewpoint.
    await b.choose('start', 'haupteingang');
    await b.choose('target', 'bonobo');
    const individually = await metres();
    // With the giraffe afterwards a more distant one pays off.
    await b.click('tour-open');
    for (const id of ['bonobo', 'giraffe']) await b.js(`document.querySelector('#list-content input[value="${id}"]').click()`);
    await b.js("document.querySelector('#list-content .primary').click()");
    await b.click('plan-go');
    assert.match(await b.text('compact'), /1\/2 Bonobo/);
    assert.ok(await metres() > individually + 100, `${await metres()} ${individually}`);
    await b.js('localStorage.clear()');
    await b.next('?fresh=b3');
  });

  await t.test('First-person view: turns and tilts with the phone, without a compass with the route', async () => {
    await b.choose('start', 'haupteingang');
    await b.choose('target', 'okapi');
    await b.click('perspective');
    await b.waitFor("!document.getElementById('first-person-hint').hidden");
    assert.match(await b.text('first-person-hint'), /Kein Kompass/);
    assert.ok(!await visible('top-bar'));
    const snap = (a, be) => b.js(`dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: ${a}, beta: ${be}, gamma: 0, absolute: true }))`);
    const map = () => b.js("document.getElementById('map').dataset.heading?.split(',').map(Number)");
    const waitFor = async (direction, tilt) => { for (let i = 0; i < 40; i++) { await snap(360 - direction, tilt[0]); await new Promise((ok) => setTimeout(ok, 80)); const [r, n] = await map(); if (Math.abs(((r - direction + 540) % 360) - 180) < 3 && Math.abs(n - tilt[1]) < 3) return; } assert.fail(`${await map()}`); };
    await waitFor(90, [45, 56]);
    await waitFor(300, [0, 0]);
    assert.doesNotMatch(await b.text('first-person-hint'), /Kompass/);
    // The hall closes from afar and opens as soon as one is inside, also when moving the map by hand.
    const roof = () => b.js("Number(document.getElementById('map').dataset.roof)");
    await b.click('perspective');
    await b.choose('start', 'okapi');
    await b.choose('target', 'riesenotter');
    await b.choose('start', 'riesenotter');
    await b.choose('target', 'ozelot');
    await b.click('perspective');
    await b.waitFor("document.getElementById('map').dataset.roof === '1.0'");
    assert.ok(!await visible('me'));
    for (let i = 0; i < 6 && await roof() > 0; i++) { await b.drag([200, 330], [0, -170]); await new Promise((ok) => setTimeout(ok, 700)); }
    assert.equal(await roof(), 0);
    await b.click('me');
    await b.waitFor("document.getElementById('map').dataset.roof === '1.0'");
    assert.ok(!await visible('me'));
    await b.click('perspective');
    await b.waitFor("document.getElementById('map').dataset.heading === undefined");
    assert.ok(await visible('top-bar'));
  });

  await t.test('Bottom bar stays in view: shifted page, keyboard, rotation, wrong height', async () => {
    const inside = () => b.js("(() => { const r = document.getElementById('compact').getBoundingClientRect(); return r.height > 55 && r.bottom <= visualViewport.height + 1 && r.top >= 0; })()");
    const size = (width, height) => b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    for (const [w, h] of [[390, 780], [390, 420], [390, 780], [780, 360], [390, 700], [390, 780]]) { await size(w, h); await new Promise((ok) => setTimeout(ok, 250)); assert.ok(await inside(), `${w}x${h}`); }
    // Page taller than the screen and shifted, as after a keyboard on iOS.
    await b.js("document.documentElement.style.overflow = document.body.style.overflow = 'visible'; document.body.style.height = '1500px'; scrollTo(0, 300)");
    await b.click('target');
    await b.click('search-close');
    await new Promise((ok) => setTimeout(ok, 800));
    assert.equal(await b.js('scrollY'), 0);
    assert.ok(await inside());
    await b.openPage('?fresh=9');
  });

  await t.test('High contrast survives a reload', async () => {
    await b.click('contrast');
    await b.openPage('?fresh=2');
    assert.ok(await b.js("document.documentElement.classList.contains('contrast')"));
    await b.click('contrast');
  });

  await t.test('English', async () => {
    await b.click('language');
    await b.waitFor("document.documentElement.lang === 'en' && !!document.querySelector('#map canvas')");
    await b.choose('start', 'lion');
    await b.choose('target', 'nearest toi');
    assert.match(await b.text('result'), /\d+ min/);
    await b.click('now');
    assert.match(await list(), /Keeper talk/);
    await b.click('list-close');
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth && document.getElementById("panel").scrollWidth <= innerWidth'));
    assert.deepEqual(b.foreignRequests(), []);
    assert.deepEqual(b.errors(), []);
  });
});
