import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { INSIDE, OUTSIDE, openPage } from '../support/app.mjs';

const release = mock.fn(async () => {});
const p = await openPage({
  permission: 'prompt', wakeLock: { request: async () => ({ release }) },
  sensors: { requestPermission: async () => 'granted' },
}).start();
const following = () => p.$('me').getAttribute('aria-pressed') === 'true';
const FAR = [12.3690, 51.3500];

test('Position button: searches, follows, shows the dot', async () => {
  p.click('me');
  assert.equal(p.text('notice'), 'Standort wird gesucht …Start von Hand wählen');
  assert.equal(p.$('notice').hidden, false);
  p.gps();
  assert.equal(p.$('notice').hidden, true);
  assert.equal(following(), true);
  assert.equal(p.text('start'), 'StartMein Standort');
  assert.deepEqual(p.map.getCenter().toArray(), INSIDE);
  assert.equal(p.map.getZoom(), 17.5);
  await p.settle();
  assert.equal(p.map.sources.accuracy.data.geometry.type, 'Polygon');
  assert.deepEqual(p.saved().snapshot, { start: 'gps', follow: true }, 'the position itself is never stored');
});

test('Following ends as soon as a hand moves the map, a tap brings it back', () => {
  p.map.emit('dragstart');
  assert.equal(following(), false);
  p.map.jumpTo({ center: FAR });
  p.click('me');
  assert.equal(following(), true);
  assert.deepEqual(p.map.getCenter().toArray(), INSIDE);
});

test('Inaccurate position: notice, the route keeps the last good one', () => {
  p.choose('target', 'Koala');
  const text = p.text('result');
  p.gps(FAR, 90);
  assert.match(p.text('notice'), /nur auf 90 m genau\. Die Route beginnt am letzten genauen Standort/);
  assert.equal(p.text('result'), text);
  p.click('notice-close');
  assert.equal(p.$('notice').hidden, true);
  p.gps(FAR, 91);
  assert.equal(p.$('notice').hidden, false, 'a new message shows up again');
});

test('Signal lost: the last position stays in use', () => {
  p.gpsError(2);
  assert.match(p.text('notice'), /Kein neuer Standort/);
  p.gps();
  assert.equal(p.$('notice').hidden, true);
});

test('Route by GPS shrinks while walking and the swap button is off', () => {
  p.choose('target', 'Löwe');
  const metres = () => Number(p.text('summary').match(/(\d+) m/)[1]), before = metres();
  p.gps(FAR);
  assert.ok(metres() < before);
  assert.equal(p.$('swap').disabled, true);
  p.click('swap');
  assert.equal(p.text('start'), 'StartMein Standort');
});

test('First-person view: map tilts, turns with the route, then with the compass', async () => {
  p.gps();
  p.click('perspective');
  await p.settle();
  assert.equal(document.body.classList.contains('first-person'), true);
  assert.ok(p.map.getLayer('houses') && p.map.getLayer('haze'));
  assert.equal(p.map.getLayer('animal-areas').layout.visibility, 'none');
  p.wait(1500);
  assert.match(p.text('first-person-hint'), /Kein Kompass: Die Karte dreht sich mit der Route/);
  p.draw(80);
  assert.ok(p.map.getPitch() > 55);
  const angles = { alpha: 270, beta: 48, gamma: 0, absolute: true };
  p.fire(p.window, 'deviceorientationabsolute', angles);
  p.draw(80);
  assert.ok(Math.abs(p.map.getBearing() - 90) < 2 || Math.abs(p.map.getBearing() + 270) < 2, `${p.map.getBearing()}`);
  assert.equal(p.text('first-person-hint'), '');
  p.fire(p.window, 'deviceorientationabsolute', { ...angles, alpha: 200 });
  p.draw(80);
  assert.ok(Math.abs(p.map.getBearing() - 160) < 2, `${p.map.getBearing()}`);
});

test('First-person view: moved by hand it waits for the position button', () => {
  p.map.emit('dragstart');
  assert.equal(document.body.classList.contains('moved'), true);
  p.click('me');
  assert.equal(document.body.classList.contains('moved'), false);
  assert.equal(document.body.classList.contains('first-person'), true);
});

test('Leaving the first-person view: flat map, layers gone, screen may sleep', async () => {
  p.click('perspective');
  await p.settle();
  assert.equal(document.body.classList.contains('first-person'), false);
  assert.equal(p.map.getPitch(), 0);
  assert.equal(p.map.getLayer('houses'), undefined);
  assert.equal(release.mock.callCount(), 1);
});

test('Second tap on the position button looks ahead', async () => {
  if (!following()) p.click('me');
  p.click('me');
  await p.settle();
  assert.equal(document.body.classList.contains('first-person'), true);
  p.fire(document, 'visibilitychange');
  p.click('perspective');
  await p.settle();
  assert.deepEqual(p.map.getCenter().toArray(), INSIDE);
});

test('Without route and compass the walking direction counts', async () => {
  p.click('clear-target');
  p.click('perspective');
  await p.settle();
  p.gps([INSIDE[0] - 0.0005, INSIDE[1]]);
  p.draw(120);
  assert.ok(Math.abs(p.map.getBearing() - 270) < 3 || Math.abs(p.map.getBearing() + 90) < 3, `${p.map.getBearing()}`);
  p.click('perspective');
  await p.settle();
});

test('Outside the zoo: notice, no following, route from the entrance', () => {
  p.choose('target', 'Koala');
  if (!following()) p.click('me');
  assert.equal(following(), true);
  p.gps(OUTSIDE);
  assert.match(p.text('notice'), /Du bist gerade nicht im Zoo\. Die Route beginnt am Eingang\./);
  assert.equal(following(), false);
  assert.match(p.text('summary'), /^\d+ Min\. · \d+ m Koala$/);
});

test('Permission refused: explains and stops asking', () => {
  p.gpsError(1);
  assert.match(p.text('notice'), /Zugriff auf den Standort ist nicht erlaubt/);
  assert.equal([...p.watches.values()].some((w) => w.on), false);
  p.click('pick-start');
  assert.equal(p.$('search').open, true);
  p.click(p.button('hits', 'Eingang'));
  assert.equal(p.$('notice').hidden, true);
  assert.match(p.text('summary'), /^\d+ Min\./);
});

test('Never a position: says so', () => {
  p.click('me');
  p.gpsError(3);
  assert.match(p.text('notice'), /lässt sich gerade nicht bestimmen/);
  p.gps(INSIDE, 200);
  assert.match(p.text('notice'), /Warte kurz im Freien/);
});

test('View from the start of the route without a position', async () => {
  p.gpsError(1);
  p.choose('start', 'Eingang');
  p.choose('target', 'Koala');
  p.click('perspective');
  await p.settle();
  p.wait(1500);
  assert.match(p.text('first-person-hint'), /Kein Standort: Blick vom Start der Route/);
  p.click('clear-target');
  assert.equal(document.body.classList.contains('first-person'), false, 'without route and position there is nothing to look at');
});

test('Card without a start: the route begins with GPS', () => {
  p.click('start');
  p.click(p.button('hits', 'Mein Standort'));
  p.gps();
  p.tapMap('loewe');
  assert.match(p.text('card-text'), /Min\. ab Mein Standort/);
  p.click('card-route');
  assert.match(p.text('summary'), /Löwe/);
});

test('Long press: pin with start and route, no tour, no info', () => {
  p.tapMap();
  const box = p.map.getCanvasContainer(), touch = (name, x = 100, y = 100, n = 1) => p.fire(box, name, { touches: Array.from({ length: n }, () => ({ clientX: x, clientY: y })) });
  touch('touchstart'); touch('touchmove', 120, 100); p.wait(600);
  assert.equal(p.$('card').hidden, true, 'moving is no long press');
  touch('touchstart', 1, 1, 2); p.wait(600);
  assert.equal(p.$('card').hidden, true, 'two fingers are no long press');
  const old = p.map.unproject;
  p.map.unproject = () => ({ lng: 12.3690, lat: 51.3500 });
  touch('touchstart'); p.wait(500);
  assert.equal(p.text('card-name'), 'Punkt auf der Karte');
  assert.equal(navigator.vibrate.mock.callCount(), 1);
  p.tapMap();
  assert.equal(p.$('card').hidden, false, 'letting go is not a tap');
  touch('touchend');
  assert.equal(p.$('card-tour').hidden, true);
  assert.equal(p.$('card-info').hidden, true);
  p.click('card-start');
  assert.equal(p.text('start'), 'StartPunkt auf der Karte');
  assert.deepEqual(p.saved().snapshot.startPoint, [12.3690, 51.3500]);
  p.map.unproject = old;
  touch('touchstart'); touch('touchend');
  p.map.emit('contextmenu', { lngLat: { lng: 12.3704, lat: 51.3484 } });
  assert.equal(p.text('card-name'), 'Punkt auf der Karte');
  p.click('card-route');
  assert.deepEqual(p.saved().snapshot.targetPoint, [12.3704, 51.3484]);
  p.map.emit('contextmenu', { lngLat: { lng: 12.40, lat: 51.40 } });
  assert.match(p.text('card-text'), /Hier ist kein Weg in der Nähe/);
  assert.equal(p.$('card-route').disabled, true);
  touch('touchstart');
  p.map.emit('contextmenu', { lngLat: { lng: 12.3704, lat: 51.3484 } });
  p.click('card-close');
});

test('Coming back the next day starts afresh', () => {
  p.fire(document, 'visibilitychange');
  assert.equal(p.reloads.count, 0);
  p.setTime('2026-10-07T09:30:00+02:00');
  p.fire(document, 'visibilitychange');
  assert.equal(p.reloads.count, 1);
});
