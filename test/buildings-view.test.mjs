import './support/hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { Buildings, HAZE } = await import('../src/buildings.ts');
const { default: data } = await import('../data/buildings.json', { with: { type: 'json' } });

/** Records the calls. Constants are their own names. */
function fakeGl({ links = true } = {}) {
  const calls = [];
  const gl = new Proxy({}, { get: (_, k) => (/^[A-Z_0-9]+$/.test(k) ? k : (...a) => {
    calls.push([k, ...a]);
    return k === 'getProgramParameter' ? links : k === 'getProgramInfoLog' ? 'syntax error' : k === 'getUniformLocation' ? a[1] : {};
  }) });
  return { gl, calls, of: (name) => calls.filter((c) => c[0] === name) };
}
const camera = { lng: 0, lat: 0, bearing: 0, pitch: 60 };
const map = { getCenter: () => ({ lng: camera.lng, lat: camera.lat }), getBearing: () => camera.bearing, getPitch: () => camera.pitch };
const matrix = { defaultProjectionData: { mainMatrix: Array.from({ length: 16 }, (_, i) => (i % 5 ? 0 : 1)) } };
const [LON, LAT] = data.origin, METRES = 6378137 * Math.cos((LAT * Math.PI) / 180);
/** Middle of an outline in degrees. */
const middle = (b) => { const r = b.rings.toSorted((x, y) => y.length - x.length)[0], c = [0, 1].map((k) => (Math.min(...r.map((q) => q[k])) + Math.max(...r.map((q) => q[k]))) / 2); return [LON + c[0] / METRES / (Math.PI / 180), LAT + (c[1] / METRES / (Math.PI / 180)) * Math.cos((LAT * Math.PI) / 180)]; };
const gondwanaland = data.buildings.find((b) => b.zone === 'Gondwanaland' && b.open);
const lookAt = ([lng, lat]) => Object.assign(camera, { lng, lat });

const view = new Buildings(map), [haze, houses] = view.layers(), g = fakeGl();
haze.onAdd(map, g.gl); houses.onAdd(map, g.gl);
const render = () => { g.calls.length = 0; houses.render(g.gl, matrix); return g; };

test('Haze: one flat shape across everything, drawn without depth', () => {
  assert.ok(HAZE[0] < HAZE[1]);
  lookAt(data.origin);
  g.calls.length = 0;
  haze.render(g.gl, matrix);
  assert.deepEqual(g.of('drawArrays'), [['drawArrays', 'TRIANGLES', 0, 6]]);
  assert.deepEqual(g.of('uniform2f')[0].slice(2).map(Math.round), [0, 0]);
  assert.ok(g.of('disable').some((c) => c[1] === 'DEPTH_TEST'));
});

test('Far from all houses: every roof closed, each corner drawn once in one go', () => {
  lookAt([LON + 0.05, LAT]);
  render();
  const triangles = g.of('drawArrays').filter((c) => c[1] === 'TRIANGLES');
  assert.equal(triangles.length, 1);
  assert.equal(triangles[0][3], data.buildings.reduce((s, b) => s + b.roof.length + b.wall.length, 0));
  assert.equal(view.openingAt(middle(gondwanaland)), 0);
});

test('Inside Gondwanaland the roof is gone, its outline stays', () => {
  // Seen from straight above no house is in the line of sight, only the distance counts.
  camera.pitch = 0;
  lookAt(middle(gondwanaland));
  render();
  camera.pitch = 60;
  assert.equal(view.openingAt(middle(gondwanaland)), 1);
  assert.ok(g.of('uniform1i').some((c) => c[2] === 1), 'only the part near the ground');
});

test('On the way there the roof fades: depth first, then half transparent', () => {
  const [lng, lat] = middle(gondwanaland);
  let half = 0;
  for (let i = 0; i < 80 && !(half > 0.1 && half < 0.9); i++) { lookAt([lng + i * 0.00003, lat]); render(); half = view.openingAt(middle(gondwanaland)); }
  assert.ok(half > 0.1 && half < 0.9, `${half}`);
  assert.ok(g.of('colorMask').length >= 2);
  assert.ok(g.of('uniform1f').some((c) => c[2] > 0 && c[2] < 1));
});

test('Contrast mode uses its own colours', () => {
  view.contrast = true;
  render();
  assert.deepEqual(g.of('uniform3f')[0].slice(2), [0.92, 0.92, 0.92]);
  view.contrast = false;
});

test('A shader that does not compile is reported', () => {
  assert.throws(() => new Buildings(map).layers()[0].onAdd(map, fakeGl({ links: false }).gl), /syntax error/);
});
