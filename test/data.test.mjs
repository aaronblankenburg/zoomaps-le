import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { haversine, inRing } from '../src/lib/geo.ts';
import { snapToEdge, findRoute } from '../src/lib/route.ts';
import { GONDWANALAND, walkable, nearestEdge } from '../scripts/lib/graph.mjs';
import { loadOsm, point } from '../scripts/lib/osm.mjs';
import { slug } from '../scripts/lib/slug.mjs';
import { inZoo } from '../scripts/lib/animals.mjs';
import { KINDS, ICONS } from '../src/zones.ts';

const readJson = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const graph = await readJson('graph.json');
const { animals } = await readJson('animals.json');
const { facilities } = await readJson('facilities.json');
const all = [...animals, ...facilities];
const { entranceId, exit, shopExit } = graph.meta;

test('Edges: length > 0, matches the geometry, vertices exist, ids unique', () => {
  assert.equal(new Set(graph.edges.map((k) => k.id)).size, graph.edges.length);
  for (const k of graph.edges) {
    assert.ok(k.length > 0, k.id);
    const m = k.geometry.reduce((x, p, i) => (i ? x + haversine(k.geometry[i - 1], p) : 0), 0);
    assert.ok(Math.abs(m - k.length) < 0.02, k.id);
    assert.deepEqual(graph.vertices[k.from], k.geometry[0]);
    assert.deepEqual(graph.vertices[k.to], k.geometry.at(-1));
    assert.equal(k.blocked, 'reason' in k, k.id);
  }
});

test('Animals: fields, unique ids, valid targets', () => {
  const ids = new Set(animals.map((t) => t.id));
  assert.equal(ids.size, animals.length);
  for (const t of animals) {
    assert.ok(['active', 'winter', 'rebuilding', 'no_position'].includes(t.status), t.id);
    assert.ok(t.name && t.zone && typeof t.hint === 'string', t.id);
    assert.equal(t.viewpoints.length === 0, t.status === 'no_position', t.id);
    for (const s of [...t.viewpoints, ...t.places ?? []]) assert.equal(typeof s.verified, 'boolean', t.id);
  }
});

test('Every animal has a spot on the map, own places lie in the zoo', async () => {
  const { areas, points, boundary } = await readJson('map.json');
  const onMap = new Set([...areas.features, ...points.features].flatMap((f) => f.properties.animals ?? []));
  assert.deepEqual(animals.filter((t) => !onMap.has(t.id)).map((t) => t.id), []);
  for (const t of animals) for (const o of t.places ?? []) assert.ok(inZoo([o.lon, o.lat], boundary), t.id);
});

test('Facilities: all from the zoo map present, with a known kind, a place in the zoo and a target', async () => {
  const [{ facilities: plan }, { boundary }] = await Promise.all(['zoo-map-comparison.json', 'map.json'].map(readJson));
  assert.deepEqual(plan.map((e) => slug(e.name)).filter((id) => !facilities.some((e) => e.id === id)), []);
  assert.equal(new Set(all.map((t) => t.id)).size, all.length);
  for (const e of facilities) {
    assert.ok(e.name && KINDS[e.kind] && typeof e.hint === 'string', e.id);
    assert.ok(e.places.length && e.places.every((o) => inZoo([o.lon, o.lat], boundary) && typeof o.verified === 'boolean'), e.id);
    assert.ok(e.viewpoints.length, e.id);
  }
});

test('Every viewpoint: at most 30 m from a path, reachable there and back', () => {
  const outward = walkable(graph, entranceId), toExit = walkable(graph, exit, { backwards: true });
  assert.ok(outward.has(exit));
  for (const t of all) for (const s of t.viewpoints) {
    const { offset, edge } = nearestEdge(graph, [s.lon, s.lat]);
    assert.ok(offset <= 30, `${t.id}: ${offset.toFixed(0)} m`);
    assert.ok(outward.has(edge.from) && outward.has(edge.to), `${t.id}: not reachable`);
    assert.ok(toExit.has(edge.to) || toExit.has(edge.from), `${t.id}: no path to the exit`);
  }
});

const inHall = (t) => t.hint.includes('In der Halle Gondwanaland.');

test('Places in Gondwanaland have their target inside the hall, all others outside', async () => {
  const osm = await loadOsm();
  const hall = osm.way.get(GONDWANALAND).nodes.map((n) => point(osm, n));
  // Points set by hand may deviate.
  for (const t of all) for (const s of t.viewpoints) if (!s.hand) assert.equal(inRing([s.lon, s.lat], hall), inHall(t), t.id);
});

test('Navigate in Gondwanaland: from the main entrance, between places and to the exit', () => {
  const placement = (p) => snapToEdge(graph, p, { max: 30 });
  const indoor = all.filter(inHall).map((t) => [t.id, t.viewpoints.map((s) => placement([s.lon, s.lat]))]);
  assert.ok(indoor.length > 25);
  const [entry, exitSnap] = [entranceId, exit].map((k) => [placement(graph.vertices[k])]);
  assert.ok(findRoute(graph, entry, [placement(shopExit)]), 'entrance → exit through the shop');
  for (const [id, l] of indoor) {
    assert.ok(findRoute(graph, entry, l), `entrance → ${id}`);
    assert.ok(findRoute(graph, l, exitSnap), `${id} → exit`);
    for (const [id2, l2] of indoor) assert.ok(findRoute(graph, l, l2), `${id} → ${id2}`);
  }
});

test('Every animal and gate has an emoji or its own image, no image is superfluous', async () => {
  const fileNames = [...(await readFile(new URL('../src/images.ts', import.meta.url), 'utf8')).matchAll(/^  '?([a-z-]+)'?: '([a-z-]+)',$/gm)];
  const files = (await readdir(new URL('../src/animal-images', import.meta.url))).map((d) => d.replace('.svg', ''));
  const ids = fileNames.map((m) => m[1]);
  assert.deepEqual(fileNames.map((m) => m[2]).sort(), files.sort());
  assert.deepEqual([...animals.map((t) => t.id), 'main-entrance', 'exit'].filter((id) => !ICONS[id] && !ids.includes(id)), []);
  assert.deepEqual(ids.filter((id) => !['main-entrance', 'exit'].includes(id) && !animals.some((t) => t.id === id)), []);
});
