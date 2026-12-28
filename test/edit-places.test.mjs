import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { haversine } from '../src/lib/geo.ts';
import { HALL, HALL_SPOT_HINT, NEIGHBOUR_HINT, applyChange, pathfinder, writeOut } from '../scripts/lib/animals.mjs';
import { loadOsm } from '../scripts/lib/osm.mjs';

const readJson = async (d) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const [graph, { boundary }, { animals }, osm] = await Promise.all([readJson('graph'), readJson('map'), readJson('animals'), loadOsm()]);
const paths = pathfinder(osm, graph), change = (t, a) => applyChange(t, a, { boundary, paths });
const find = (id) => structuredClone(animals.find((t) => t.id === id));
const gap = (s, p) => haversine([s.lon, s.lat], p);
const NEAR_KOALA = [12.3700, 51.3488];

test('A moved viewpoint snaps to the nearest path and counts as set by hand', () => {
  const { viewpoints: [s] } = change(find('koala'), { viewpoints: [{ lat: NEAR_KOALA[1], lon: NEAR_KOALA[0], verified: true, fresh: true }] });
  assert.deepEqual([s.verified, s.hand], [false, true]);
  assert.ok(Math.abs(gap(s, NEAR_KOALA) - paths.snapToPath(NEAR_KOALA).offset) < 0.5);
});

test('An additional viewpoint keeps its distance, duplicates are dropped', () => {
  const t = find('koala'), [first] = t.viewpoints;
  const added = change(t, { viewpoints: [first, { ...first, fresh: true, added: true }] }).viewpoints;
  assert.equal(added.length, 2);
  assert.ok(gap(added[1], [first.lon, first.lat]) >= 3.9);
  assert.equal(change(t, { viewpoints: [first, { ...first }] }).viewpoints.length, 1);
});

test('Suggestions inside the hall stay inside', () => {
  const t = { ...find('riesenotter'), hint: `${HALL} ${HALL_SPOT_HINT}` }, [o] = t.places;
  const r = change(t, { places: [{ ...o, fresh: true }], viewpoints: [{ ...o, fresh: true, suggestion: true }] });
  assert.ok(paths.indoor([r.viewpoints[0].lon, r.viewpoints[0].lat]));
  assert.equal(r.hint, HALL, 'the place is no longer approximate');
});

test('Verifying marks places and viewpoints, undo restores the previous state', () => {
  const t = { ...find('pudu'), hint: `${NEIGHBOUR_HINT} Rest.` };
  const r = change(t, { verified: true });
  assert.ok(r.viewpoints.every((s) => s.verified));
  assert.equal(r.hint, 'Rest.');
  assert.deepEqual(change(r, { back: { hint: t.hint, viewpoints: t.viewpoints } }), t);
  assert.equal(change(r, { back: { hint: '', places: t.viewpoints, viewpoints: t.viewpoints } }).places.length, t.viewpoints.length);
});

test('Nonsense is refused with a reason', () => {
  const t = find('koala'), s = t.viewpoints[0];
  for (const [a, reason] of [
    [{ viewpoints: [] }, /Mindestens ein Sichtpunkt/], [{ viewpoints: 'x' }, /Ungültige Punktliste/], [{ places: [{ lat: 'x', lon: 1 }] }, /Ungültige Koordinate/],
    [{ places: [{ lat: 51.3, lon: 12.3 }] }, /außerhalb des Zoos/], [{ back: { hint: 5, viewpoints: [s] } }, /Ungültiger Hinweis/],
  ]) assert.throws(() => change(t, a), reason);
});

test('Written files are complete and readable again', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'zoomaps-test-'));
  t.after(() => rm(folder, { recursive: true }));
  const file = pathToFileURL(join(folder, 'facilities.json'));
  await writeOut(file, [{ id: 'a', viewpoints: [{ lat: 1, lon: 2 }], places: [] }]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { facilities: [{ id: 'a', viewpoints: [{ lat: 1, lon: 2 }], places: [] }] });
  assert.deepEqual(await readdir(folder), ['facilities.json']);
});
