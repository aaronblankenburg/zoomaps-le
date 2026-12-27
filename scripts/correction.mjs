#!/usr/bin/env node
// Creates a correction for a whole OSM way and copies its geometry for that:
//   npm run correction -- 36328225 blocked=true "Baustelle, vor Ort geprüft"
import { readFile, writeFile } from 'node:fs/promises';
import { loadOsm, point } from './lib/osm.mjs';
import { loadPaths } from './lib/paths.mjs';

const [id, ...rest] = process.argv.slice(2);
const values = {}, text = [];
for (const r of rest) {
  const m = r.match(/^(stairs|indoor|oneWay|blocked|seasonal)=(true|false|-?1|0)$/);
  if (m) values[m[1]] = JSON.parse(m[2]); else text.push(r);
}
const osm = await loadOsm();
if (!loadPaths(osm).paths.some((w) => w.ref === `way/${id}`) || !Object.keys(values).length || !text.length) {
  console.error('Usage: npm run correction -- <way id in the zoo> <attribute>=<value> "<hint>"\nAttributes: stairs, indoor, blocked, seasonal (true/false), oneWay (0, 1, -1)');
  process.exit(1);
}
const file = new URL('../data/corrections.geojson', import.meta.url);
const k = JSON.parse(await readFile(file, 'utf8'));
k.features.push({
  type: 'Feature',
  properties: { action: 'change', ...values, hint: text.join(' '), osm: `way/${id}`, date: new Date().toISOString().slice(0, 10) },
  geometry: { type: 'LineString', coordinates: osm.way.get(+id).nodes.map((n) => point(osm, n)) },
});
await writeFile(file, JSON.stringify(k, null, 1) + '\n');
console.log(`Correction ${k.features.length} saved. Now run: npm run graph`);
