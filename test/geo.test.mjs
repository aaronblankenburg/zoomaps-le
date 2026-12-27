import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine, projectPoint, clipToZoo, intersection } from '../src/lib/geo.ts';
import { classification, loadOsm, point, rings } from '../scripts/lib/osm.mjs';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b}`);

test('haversine: a thousandth of a degree', () => {
  near(haversine([12.37, 51.35], [12.37, 51.351]), 111.19, 0.05);
  near(haversine([12.37, 51.35], [12.371, 51.35]), 69.45, 0.05);
});

test('Projection hits the middle and clamps at the ends', () => {
  const a = [12.37, 51.35], b = [12.372, 51.35];
  const m = projectPoint([12.371, 51.3501], a, b);
  near(m.t, 0.5, 1e-9);
  near(m.offset, 11.12, 0.05);
  assert.equal(projectPoint([12.36, 51.35], a, b).t, 0);
  assert.equal(projectPoint([12.37, 51.35], a, a).offset, 0);
});

test('Clipping: inside, outside, crossed twice', () => {
  const ring = [[0, 51], [1, 51], [1, 52], [0, 52], [0, 51]];
  assert.deepEqual(clipToZoo([0.2, 51.5], [0.8, 51.5], ring), [[0, 1]]);
  assert.deepEqual(clipToZoo([2, 51.5], [3, 51.5], ring), []);
  const [[t0, t1]] = clipToZoo([-1, 51.5], [2, 51.5], ring);
  near(t0, 1 / 3, 1e-9);
  near(t1, 2 / 3, 1e-9);
  assert.equal(intersection([0, 51], [1, 51], [0, 52], [1, 52]), null);
});

test('Classification by tags', () => {
  assert.equal(classification({ highway: 'footway' }), 'visitor');
  assert.equal(classification({ highway: 'service' }), 'doubtful');
  assert.equal(classification({ highway: 'service', access: 'private' }), 'blocked');
  assert.equal(classification({ highway: 'service', access: 'private', foot: 'permissive' }), 'doubtful');
  assert.equal(classification({ highway: 'path', access: 'no' }), 'blocked');
});

test('Raw data: node ids complete, zoo grounds closed', async () => {
  const osm = await loadOsm();
  for (const w of osm.way.values()) for (const n of w.nodes) assert.ok(point(osm, n), `Node ${n} is missing`);
  const zoo = [...osm.relation.values()].find((r) => r.tags.tourism === 'zoo');
  assert.equal(rings(osm, zoo).length, 1);
});
