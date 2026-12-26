import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine, projiziere, schneideZu, schnitt } from '../scripts/lib/geo.mjs';
import { einstufung, ladeOsm, punkt, ringe } from '../scripts/lib/osm.mjs';

const nah = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test('haversine: ein Tausendstel Grad', () => {
  nah(haversine([12.37, 51.35], [12.37, 51.351]), 111.19, 0.05);
  nah(haversine([12.37, 51.35], [12.371, 51.35]), 69.45, 0.05);
});

test('Projektion trifft Mitte und klemmt an Enden', () => {
  const a = [12.37, 51.35], b = [12.372, 51.35];
  const m = projiziere([12.371, 51.3501], a, b);
  nah(m.t, 0.5, 1e-9);
  nah(m.abstand, 11.12, 0.05);
  assert.equal(projiziere([12.36, 51.35], a, b).t, 0);
  assert.equal(projiziere([12.37, 51.35], a, a).abstand, 0);
});

test('Zuschneiden: innen, außen, zweimal gekreuzt', () => {
  const ring = [[0, 51], [1, 51], [1, 52], [0, 52], [0, 51]];
  assert.deepEqual(schneideZu([0.2, 51.5], [0.8, 51.5], ring), [[0, 1]]);
  assert.deepEqual(schneideZu([2, 51.5], [3, 51.5], ring), []);
  const [[t0, t1]] = schneideZu([-1, 51.5], [2, 51.5], ring);
  nah(t0, 1 / 3, 1e-9);
  nah(t1, 2 / 3, 1e-9);
  assert.equal(schnitt([0, 51], [1, 51], [0, 52], [1, 52]), null);
});

test('Einstufung nach Tags', () => {
  assert.equal(einstufung({ highway: 'footway' }), 'besucher');
  assert.equal(einstufung({ highway: 'service' }), 'zweifel');
  assert.equal(einstufung({ highway: 'service', access: 'private' }), 'gesperrt');
  assert.equal(einstufung({ highway: 'service', access: 'private', foot: 'permissive' }), 'zweifel');
  assert.equal(einstufung({ highway: 'path', access: 'no' }), 'gesperrt');
});

test('Rohdaten: Node-IDs vollständig, Zoogelände geschlossen', async () => {
  const osm = await ladeOsm();
  for (const w of osm.way.values()) for (const n of w.nodes) assert.ok(punkt(osm, n), `Node ${n} fehlt`);
  const zoo = [...osm.relation.values()].find((r) => r.tags.tourism === 'zoo');
  assert.equal(ringe(osm, zoo).length, 1);
});
