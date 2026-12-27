#!/usr/bin/env node
// Adds missing animals and suggested viewpoints to data/animals.json.
// Entries maintained by hand stay untouched. With --recompute only those animals
// are recomputed where nothing has been verified or moved by hand yet.
import { readFile } from 'node:fs/promises';
import { nearestEdge } from './lib/graph.mjs';
import { haversine, inRing, projectPoint, intersection } from '../src/lib/geo.ts';
import { loadOsm, point, rings } from './lib/osm.mjs';
import { slug } from './lib/slug.mjs';
import { FACILITIES, HALL, HALL_SPOT_HINT, NEIGHBOUR_HINT, ANIMALS, writeOut, pathfinder } from './lib/animals.mjs';

const RECOMPUTE = process.argv.includes('--recompute');
const NEAR_M = 8, SPACING_M = 30, MAX_SPOTS = 4, STEP_M = 2;
const readJson = async (u) => JSON.parse(await readFile(u, 'utf8'));
const osm = await loadOsm();
const graph = await readJson(new URL('../data/graph.json', import.meta.url));
const { animals: plan, facilities: planFacilities } = await readJson(new URL('../data/zoo-map-comparison.json', import.meta.url));
const old = await readJson(ANIMALS).catch((e) => { if (e.code === 'ENOENT') return { animals: [] }; throw e; });

const { outdoors, nearest } = pathfinder(osm, graph);
// Candidates: every 2 m on usable paths
const candidates = [];
for (const k of graph.edges.filter(outdoors)) for (let i = 1; i < k.geometry.length; i++) {
  const [a, b] = [k.geometry[i - 1], k.geometry[i]];
  const n = Math.max(1, Math.ceil(haversine(a, b) / STEP_M));
  for (let j = 0; j <= n; j++) candidates.push([a[0] + (j / n) * (b[0] - a[0]), a[1] + (j / n) * (b[1] - a[1])]);
}
const building = [...osm.way.values()].filter((w) => w.tags.building && w.tags.building !== 'roof')
  .map((w) => ({ id: `way/${w.id}`, c: w.nodes.map((n) => point(osm, n)) }));

const outlines = (ref) => {
  const [type, id] = ref.split('/');
  if (type === 'node') return [];
  const o = osm[type].get(+id);
  return (type === 'way' ? [o.nodes] : rings(osm, o)).map((r) => r.map((n) => point(osm, n)));
};
function borderPoint(p, ring) {
  let b = { offset: Infinity };
  for (let i = 1; i < ring.length; i++) { const pr = projectPoint(p, ring[i - 1], ring[i]); if (pr.offset < b.offset) b = pr; }
  return b;
}
const occluded = (p, q, ref) => building.some((g) => g.id !== ref && g.c.some((x, i) => i && intersection(p, q, g.c[i - 1], x) !== null));

function suggestions(t) {
  const points = [];
  const take = (p) => { if (points.length < MAX_SPOTS && points.every((q) => haversine(p, q) >= (points.fixed ? SPACING_M : 5))) points.push(p); };
  for (const ref of t.lookouts ?? []) {
    const b = nearestEdge(graph, point(osm, +ref.split('/')[1]), outdoors);
    if (b.offset <= 30) take(b.point);
  }
  points.fixed = true;
  const auto = [];
  for (const ref of t.osm) {
    const [type, id] = ref.split('/');
    const o = osm[type].get(+id);
    if (o.tags.building && t.lookouts) continue;
    if (type === 'node') { if (!t.lookouts) auto.push(...[nearest(point(osm, +id))].filter((b) => b.offset <= 30).map((b) => ({ p: b.point, d: b.offset }))); continue; }
    for (const ring of outlines(ref)) for (const p of candidates) {
      const r = borderPoint(p, ring);
      const d = inRing(p, ring) ? 0 : r.offset;
      if (d <= 30) auto.push({ p, d, target: r.point, ref });
    }
  }
  if (!auto.length) return points;
  // First the nearest point, then further good spots at a distance from each other.
  // Checked in ascending order, so that the costly occlusion test only runs for points that qualify.
  auto.sort((x, y) => Math.max(x.d, 2) - Math.max(y.d, 2));
  let boundary = null;
  for (const { p, d, target, ref } of auto) {
    if (points.length >= MAX_SPOTS || (boundary !== null && d > boundary)) break;
    if (points.some((q) => haversine(p, q) < SPACING_M) && boundary !== null) continue;
    if (d && target && occluded(p, target, ref)) continue;
    boundary ??= Math.max(NEAR_M, d + 1);
    take(p);
  }
  return points;
}

const sp = (p) => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), verified: false });
const WINTER_HINT = 'Im Winter eventuell nur eingeschränkt zu sehen.';
const REBUILD_HINT = 'Anlage wird laut Zooplan noch umgestaltet.';

const targets = [{ id: 'gondwanaland', name: 'Gondwanaland', zone: 'Gondwanaland', status: 'active', hint: 'Ziel ist der Eingang der Halle.', lookouts: ['node/2994806357'], osm: [] }];
for (const t of plan) {
  const inHall = t.zone === 'Gondwanaland';
  const without = !inHall && t.match === 'missing' && !t.placement;
  targets.push({
    id: slug(t.name), name: t.name, zone: t.zone,
    status: without ? 'no_position' : t.status ?? 'active',
    hint: [inHall && HALL, t.hall && HALL_SPOT_HINT, without && 'Standort noch nicht aufgenommen.', t.placement === 'neighbour' && NEIGHBOUR_HINT, t.status === 'winter' && WINTER_HINT, t.status === 'rebuilding' && REBUILD_HINT].filter(Boolean).join(' '),
    ...(t.hall && { places: [sp(point(osm, +t.hall.split('/')[1]))] }), lookouts: t.lookouts, osm: inHall ? [] : t.osm,
  });
}
const result = [...old.animals];
let fresh = 0;
for (const { lookouts, osm: refs, ...t } of targets) {
  const i = result.findIndex((x) => x.id === t.id);
  // Entries without a position are completed as soon as the comparison provides one.
  const addition = i >= 0 && result[i].status === 'no_position' && !result[i].viewpoints.length && t.status !== 'no_position';
  const fixed = i >= 0 && [...result[i].viewpoints, ...result[i].places ?? []].some((s) => s.verified || s.hand);
  if (i >= 0 && !addition && !(RECOMPUTE && !fixed)) continue;
  const points = t.places ? t.places.map((o) => sp(nearest([o.lon, o.lat], true).point)) : suggestions({ lookouts, osm: refs }).map(sp);
  if (i >= 0) result[i] = { ...result[i], ...(addition && { status: t.status, hint: t.hint }), viewpoints: points };
  else result.push({ ...t, viewpoints: points });
  fresh++;
}
await writeOut(ANIMALS, result);

// Food, toilets, service and attractions: add missing ones, never change existing ones.
const { facilities } = await readJson(FACILITIES).catch((e) => { if (e.code === 'ENOENT') return { facilities: [] }; throw e; });
const previous = facilities.length;
for (const e of planFacilities) {
  const id = slug(e.name);
  if (facilities.some((x) => x.id === id)) continue;
  const [type, index] = e.osm.split('/');
  const o = osm[type].get(+index);
  const ring = type === 'node' ? [[o.lon, o.lat]] : o.nodes.map((n) => point(osm, n));
  const [east, north] = e.shift ?? [0, 0];
  const [lon, lat] = [0, 1].map((k) => { const w = ring.map((p) => p[k]); return (Math.min(...w) + Math.max(...w)) / 2; });
  const p = [lon + east / 69500, lat + north / 111250];
  facilities.push({
    id, name: e.name, kind: e.kind,
    hint: [e.hall && HALL, e.placement === 'neighbour' && (e.hall ? HALL_SPOT_HINT : NEIGHBOUR_HINT), e.text].filter(Boolean).join(' '),
    places: [sp(p)], viewpoints: [sp(nearest(p, e.hall).point)],
  });
}
await writeOut(FACILITIES, facilities);
console.log(`${facilities.length} facilities, ${facilities.length - previous} new`);

console.log(`${result.length} animals, ${fresh} recomputed, ${result.reduce((x, t) => x + t.viewpoints.length, 0)} viewpoints`);
for (const t of result) console.log(`  ${t.id}: ${t.viewpoints.length} ${t.status}`);
