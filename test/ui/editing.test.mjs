import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';
import { Marker } from '../support/maplibre.mjs';

const sent = [];
let answer = (a) => ({ ok: true, body: a });
const p = openPage({ env: { DEV: true } });
const { default: { animals } } = await import('../../data/animals.json', { with: { type: 'json' } });
const { default: { facilities } } = await import('../../data/facilities.json', { with: { type: 'json' } });
globalThis.fetch = mock.fn(async (url, { body }) => {
  const a = JSON.parse(body), old = [...animals, ...facilities].find((t) => t.id === a.id);
  sent.push(a);
  const r = answer({ ...old, ...state.get(a.id), ...(a.places ? { places: a.places } : {}), ...(a.viewpoints ? { viewpoints: a.viewpoints } : {}), ...(a.back ?? {}) });
  if (r.ok) state.set(a.id, r.body);
  return { ok: r.ok, text: async () => (r.ok ? JSON.stringify(r.body) : r.body) };
});
const state = new Map(), pins = [], add = Marker.prototype.addTo;
Marker.prototype.addTo = function (map) { pins.push(this); return add.call(this, map); };
await p.start();
const pin = (selector) => pins.findLast((m) => m.element.isConnected && m.element.matches(selector));
const drag = async (m, by) => { m.emit('dragstart'); const { lng, lat } = m.getLngLat(); m.setLngLat([lng + by, lat]); m.emit('dragend'); await p.settle(); };
const select = (id) => { p.$('places-choice').value = id; p.$('places-choice').onchange(); };
const viewpoints = () => [...p.map.box.querySelectorAll('.viewpoint-pin')];

test('Aerial image: on and off, areas make room, source is named', () => {
  p.click('aerial');
  assert.match(p.map.sources.aerial.tiles[0], /geodienste\.sachsen\.de/);
  assert.equal(p.map.getLayer('building').layout.visibility, 'none');
  assert.match(p.text('attribution'), /GeoSN/);
  assert.equal(p.$('aerial-attribution').hidden, false);
  p.click('aerial');
  assert.equal(p.map.getLayer('building').layout.visibility, 'visible');
  assert.equal(p.$('aerial-attribution').hidden, true);
});

test('Opening the panel: every animal is a pin, facilities only with their group', () => {
  p.click('places-open');
  assert.equal(p.$('places-panel').hidden, false);
  assert.equal(p.map.getLayer('animal-areas').layout.visibility, 'none');
  assert.ok(p.map.box.querySelectorAll('.place-pin').length > 100);
  const toilet = pin('.place-pin.square[data-id^=toilette]').element;
  assert.equal(toilet.hidden, true);
  document.querySelector('#groups [data-group="Toiletten (WC)"]').click();
  assert.equal(toilet.hidden, false);
  assert.equal(p.$('places-add').disabled, true);
  p.map.jumpTo({ zoom: 18 });
  assert.equal(document.body.classList.contains('places-names'), true);
});

test('Choosing an animal shows its numbered viewpoints', () => {
  select('gondwanaland');
  assert.match(p.text('places-position'), /Eingang der Halle/);
  select('koala');
  assert.equal(viewpoints().length, animals.find((t) => t.id === 'koala').viewpoints.length);
  assert.equal(p.$('places-remove').disabled, true);
  assert.equal(p.$('places-undo').disabled, true);
  pin('[data-id=loewe]').element.click();
  assert.equal(p.$('places-choice').value, 'loewe');
});

test('Dragging far moves the estimated viewpoints along, a little does not', async () => {
  select('loewe');
  await drag(pin('[data-id=loewe]'), 0.00002);
  assert.deepEqual(Object.keys(sent.at(-1)), ['id', 'places']);
  assert.equal(p.text('places-message'), 'Löwe gespeichert.');
  await drag(pin('[data-id=loewe]'), 0.001);
  assert.equal(sent.at(-1).viewpoints.at(-1).suggestion, true);
  assert.equal(document.body.classList.contains('saving'), false);
});

test('Undo takes back step by step', async () => {
  for (let i = 0; i < 2; i++) { assert.equal(p.$('places-undo').disabled, false); p.click('places-undo'); await p.settle(); }
  assert.ok(sent.at(-1).back.viewpoints);
  assert.equal(p.$('places-undo').disabled, true);
});

test('Adding, moving and removing a viewpoint', async () => {
  const before = viewpoints().length;
  p.click('places-add'); await p.settle();
  assert.equal(viewpoints().length, before + 1);
  assert.equal(viewpoints().at(-1).classList.contains('selected'), true);
  await drag(pin('.viewpoint-pin.selected'), 0.0001);
  assert.equal(sent.at(-1).viewpoints.at(-1).fresh, true);
  viewpoints()[0].click();
  assert.equal(viewpoints()[0].classList.contains('selected'), true);
  p.click('places-remove'); await p.settle();
  assert.equal(viewpoints().length, before);
});

test('Marking as verified on site', async () => {
  p.$('places-verified').checked = true;
  p.$('places-verified').onchange();
  await p.settle();
  assert.deepEqual(sent.at(-1), { id: 'loewe', verified: true });
});

test('A refused change is reported and can be tried again', async () => {
  const steps = p.$('places-undo').disabled;
  answer = () => ({ ok: false, body: 'Der Punkt liegt außerhalb des Zoos' });
  p.click('places-add'); await p.settle();
  assert.equal(p.text('places-message'), 'Nicht gespeichert: Der Punkt liegt außerhalb des Zoos');
  assert.equal(p.$('places-message').className, 'error');
  p.click('places-undo'); await p.settle();
  assert.equal(p.$('places-undo').disabled, steps, 'a failed undo stays available');
  answer = (a) => ({ ok: true, body: a });
});

test('Done reloads the page once everything is saved', async () => {
  p.click('places-done'); await p.settle();
  assert.equal(p.reloads.count, 1);
});
