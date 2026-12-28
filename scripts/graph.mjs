#!/usr/bin/env node
// Builds data/graph.json from raw OSM data and data/corrections.geojson (offline).
import { readFile, writeFile } from 'node:fs/promises';
import { EXIT, SHOP_EXIT, ENTRANCE, GONDWANALAND, buildGraph } from './lib/graph.mjs';
import { loadOsm, point } from './lib/osm.mjs';
import { loadPaths } from './lib/paths.mjs';

const readJson = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const osm = await loadOsm();
const { paths } = loadPaths(osm);
const line = (w) => w.nodes.map((n) => point(osm, n));
const graph = buildGraph(paths, {
  corrections: await readJson('corrections.geojson'),
  emergencyExits: new Set([...osm.node.values()].filter((n) => n.tags.entrance === 'emergency').map((n) => n.id)),
  obstacles: [...osm.way.values()]
    .filter((w) => w.nodes[0] === w.nodes.at(-1) && ((w.tags.building && w.tags.building !== 'roof') || w.tags.natural === 'water' || w.tags.landuse === 'basin' || w.tags.attraction === 'animal'))
    .map(line),
  halls: [line(osm.way.get(GONDWANALAND))],
});

const rows = (o) => o.map((x) => ' ' + JSON.stringify(x)).join(',\n');
const head = { source: '© OpenStreetMap-Mitwirkende, ODbL 1.0', osm_as_of: osm.asOf, entranceId: String(ENTRANCE), exit: String(EXIT), shopExit: point(osm, osm.node.get(SHOP_EXIT).id) };
const vertices = Object.entries(graph.vertices).map(([id, p]) => ` ${JSON.stringify(id)}:${JSON.stringify(p)}`).join(',\n');
await writeFile(new URL('../data/graph.json', import.meta.url),
  `{"meta":${JSON.stringify(head)},\n"vertices":{\n${vertices}\n},\n"plazas":[\n${rows(graph.plazas)}\n],\n"edges":[\n${rows(graph.edges)}\n]}\n`);

const m = (f) => Math.round(graph.edges.filter(f).reduce((x, k) => x + k.length, 0));
console.log(`${Object.keys(graph.vertices).length} vertices, ${graph.edges.length} edges; open ${m((k) => !k.blocked)} m, ` +
  `blocked ${m((k) => k.blocked)} m, indoor ${m((k) => k.indoor)} m, stairs ${m((k) => k.stairs)} m, one-way ${m((k) => k.oneWay)} m, ` +
  `across plazas ${m((k) => k.id.includes('/cross'))} m`);
const reasons = new Map();
for (const k of graph.edges) if (k.blocked) reasons.set(k.reason, [...(reasons.get(k.reason) ?? []), k.id]);
for (const [g, ids] of reasons) console.log(`  blocked, ${g}: ${ids.join(', ')}`);
console.log(`  discarded without connection to the entrance: ${graph.discarded.map((k) => k.id).join(', ') || 'keine'}`);
