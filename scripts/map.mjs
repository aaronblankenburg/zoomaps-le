#!/usr/bin/env node
// Builds data/map.json: slim map layers for the app from zoo.geojson and graph.json.
import { readFile, writeFile } from 'node:fs/promises';
import { inRing } from '../src/lib/geo.ts';
import { slug } from './lib/slug.mjs';

const readJson = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const [zoo, graph, { animals }, { animals: targets }] = await Promise.all(['osm/zoo.geojson', 'graph.json', 'zoo-map-comparison.json', 'animals.json'].map(readJson));

const rounded = (c) => (typeof c[0] === 'number' ? c.map((x) => +x.toFixed(6)) : c.map(rounded));
const f = (geometry, properties) => ({ type: 'Feature', geometry: { ...geometry, coordinates: rounded(geometry.coordinates) }, properties });
// For each OSM object: label, themed zone and the animals that can be chosen there.
const assignment = new Map([['way/760560327', { name: 'Gondwanaland', zone: 'Gondwanaland', animals: ['gondwanaland'] }]]);
const entry = new Map(targets.map((z) => [z.id, z]));
for (const t of animals) for (const ref of t.osm) {
  if (t.zone === 'Gondwanaland') continue;
  // Animals with places of their own stand there. The enclosure only keeps its colour.
  if (entry.get(slug(t.name))?.places) { assignment.set(ref, { zone: t.zone, ...assignment.get(ref) }); continue; }
  const e = assignment.get(ref) ?? { zone: t.zone };
  const short = t.name.replace(/ \(.*\)$/, '');
  assignment.set(ref, { ...e, name: e.name ? `${e.name}, ${short}` : short, animals: [...e.animals ?? [], slug(t.name)] });
}

const areas = [], points = [], paths = [];
let boundary;
for (const { geometry: g, properties: p } of zoo.features) {
  if (p.kind === 'boundary') { boundary = rounded(g.coordinates[0]); continue; }
  if (p.kind === 'path') continue;
  // Whole themed zones contain paths and other enclosures, so they are not enclosures themselves.
  if (p.tags.tourism === 'attraction' && g.type !== 'Point') continue;
  // Only names from the comparison, so that everything labelled can also be found.
  const more = assignment.get(p.osm) ?? {};
  // Toilets are in facilities.json.
  if (g.type === 'Point') { if (p.kind !== 'wc') points.push(f(g, { kind: p.kind, ...more })); }
  else if (g.type === 'Polygon') {
    areas.push(f(g, { kind: p.kind === 'wc' ? 'building' : p.kind, ...more }));
  }
}
// Animals without an OSM object of their own appear at their approximate viewpoint.
for (const t of animals) {
  const s = t.placement && !t.osm.length && !entry.get(slug(t.name))?.places && entry.get(slug(t.name))?.viewpoints[0];
  if (s) points.push(f({ type: 'Point', coordinates: [s.lon, s.lat] }, { kind: 'enclosure', name: t.name.replace(/^Tiere im /, ''), zone: t.zone, animals: [slug(t.name)] }));
}
// Places set by hand and the spots inside the hall.
for (const z of targets) for (const o of z.places ?? []) {
  points.push(f({ type: 'Point', coordinates: [o.lon, o.lat] }, { kind: 'enclosure', name: z.name.replace(/ \(.*\)$/, '').replace(/^Tiere im /, ''), zone: z.zone, animals: [z.id] }));
}
// Enclosures without an entry of their own belong to the zone of the animals that lie in them as points (savanna).
for (const g of areas) {
  if (g.properties.kind !== 'enclosure' || g.properties.zone) continue;
  const animal = points.find((p) => p.properties.zone && inRing(p.geometry.coordinates, g.geometry.coordinates[0]));
  if (animal) g.properties.zone = animal.properties.zone;
}
// Flower beds and basins on a plaza stay visible as a hole.
for (const p of graph.plazas) areas.push(f({ type: 'Polygon', coordinates: [p.ring, ...p.obstacles.filter((h) => h.every((q) => inRing(q, p.ring)))] }, { kind: 'plaza' }));
for (const k of graph.edges) {
  // Outline, cross links and paths on a plaza merge into its area.
  if (k.blocked || (k.plaza !== undefined && !k.stairs)) continue;
  paths.push(f({ type: 'LineString', coordinates: k.geometry }, { stairs: k.stairs, indoor: k.indoor }));
}
const fc = (features) => ({ type: 'FeatureCollection', features });
await writeFile(new URL('../data/map.json', import.meta.url),
  JSON.stringify({ source: '© OpenStreetMap-Mitwirkende, ODbL 1.0', asOf: graph.meta.osm_as_of, boundary, areas: fc(areas), points: fc(points), paths: fc(paths) }) + '\n');
console.log(`Map: ${areas.length} areas, ${points.length} points, ${paths.length} paths`);
