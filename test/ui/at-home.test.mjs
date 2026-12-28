import test from 'node:test';
import assert from 'node:assert/strict';
import { INSIDE, OUTSIDE, openPage } from '../support/app.mjs';
import { inRing, projectPoint } from '../../src/lib/geo.ts';

const p = await openPage({ permission: 'granted' }).start();
const { map } = await import('../../src/data.ts');
const ROUTE = /^\d+ Min\. · \d+ m /;

test('Position known at startup: nothing in the way, nothing stored', () => {
  p.gps(OUTSIDE);
  assert.equal(p.$('notice').hidden, true);
  assert.equal(p.text('start'), 'StartEingang');
  assert.equal(p.saved(), null);
});

test('Tapping an animal shows the way from the entrance at once', () => {
  p.tapMap('loewe');
  assert.match(p.text('card-text'), /Min\. ab Eingang/);
  p.click('card-route');
  assert.match(p.text('summary'), ROUTE);
  assert.match(p.text('notice'), /Die Route beginnt am Eingang\. ?Start von Hand wählen/);
  assert.equal(p.saved().snapshot.start, 'gps', 'tomorrow in the zoo the position counts again');
});

test('Another start chosen by hand stays, whatever GPS reports', () => {
  p.click('pick-start');
  p.click(p.button('hits', 'Koala'));
  p.gps(OUTSIDE); p.gps(INSIDE); p.gps(OUTSIDE);
  assert.equal(p.text('start'), 'StartKoala');
  assert.equal(p.$('notice').hidden, true);
  p.click('me'); p.gps(OUTSIDE);
  assert.equal(p.text('notice'), 'Du bist gerade nicht im Zoo.Start von Hand wählen');
  assert.equal(p.text('start'), 'StartKoala');
});

test('"Mein Standort" from afar becomes the entrance, in the zoo the position takes over', () => {
  p.click('start');
  p.click(p.button('hits', 'Mein Standort'));
  assert.match(p.text('summary'), /Standort wird gesucht/);
  p.gps(OUTSIDE);
  p.gpsError(3);
  assert.match(p.text('notice'), /Die Route beginnt am Eingang/, 'a missing report changes nothing');
  assert.equal(p.text('start'), 'StartEingang');
  p.draw();
  assert.equal(p.map.calls.at(-1), 'fitBounds', 'the whole route comes into view');
  p.gps(INSIDE);
  assert.equal(p.text('start'), 'StartMein Standort');
  assert.equal(p.$('notice').hidden, true);
});

test('A rough position far away counts as well, one that may be in the zoo does not', () => {
  const again = () => { p.click('start'); p.click(p.button('hits', 'Mein Standort')); };
  p.gps(OUTSIDE); again();
  p.gps(OUTSIDE, 5000);
  assert.equal(p.text('start'), 'StartEingang');
  assert.match(p.text('notice'), /nur auf 5000 m genau\. Bis dahin beginnt die Route am Eingang/);
  again();
  p.gps(INSIDE, 300);
  assert.equal(p.text('start'), 'StartMein Standort');
  assert.match(p.text('notice'), /Warte kurz im Freien/);
});

test('Swapping makes the entrance the target and keeps it that way', () => {
  p.gps(OUTSIDE);
  p.click('swap');
  p.gps(OUTSIDE); p.gps(INSIDE);
  assert.deepEqual([p.text('start'), p.text('target')], ['StartLöwe', 'ZielEingang']);
  p.click('swap');
});

test('Anywhere around the zoo there is a route: by position nearby, else from the entrance', () => {
  const seen = new Set();
  for (let i = 0; i < map.boundary.length; i += 5) for (const metres of [20, 60, 95, 130]) {
    // Outwards from the middle of the zoo.
    const [x, y] = map.boundary[i], [dx, dy] = [(x - 12.3685) * 69450, (y - 51.3499) * 111195], l = Math.hypot(dx, dy);
    const q = [x + (dx / l) * metres / 69450, y + (dy / l) * metres / 111195];
    const border = Math.min(...map.boundary.slice(1).map((b, k) => projectPoint(q, map.boundary[k], b).offset));
    // The outline has bends: some of these points lie in the middle of a large enclosure.
    if (inRing(q, map.boundary)) continue;
    p.click('start'); p.click(p.button('hits', 'Mein Standort'));
    p.gps(q, 10);
    assert.match(p.text('summary'), ROUTE, `${q}`);
    if (border > 101) assert.equal(p.text('start'), 'StartEingang', `${q}`);
    seen.add(p.text('start'));
  }
  assert.equal(seen.size, 2);
});

test('In front of the zoo behind the exit: from the entrance, not back through the turnstile', () => {
  p.click('start'); p.click(p.button('hits', 'Mein Standort'));
  p.gps([12.37095, 51.34805], 10);
  assert.equal(p.text('start'), 'StartEingang');
  assert.match(p.text('summary'), ROUTE);
});

test('Planning a tour at home begins at the entrance', () => {
  p.gps(OUTSIDE);
  p.click('tour-open');
  for (const id of ['koala', 'loewe']) p.check(p.$('list-content').querySelector(`input[value="${id}"]`), true);
  p.click(p.$('list-content').querySelector('button.primary'));
  p.gps(OUTSIDE);
  assert.equal(p.text('plan-start'), 'ab Eingang');
  assert.match(p.text('plan-text'), /km|\d+ m/);
});
