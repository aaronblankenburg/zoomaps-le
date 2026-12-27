#!/usr/bin/env node
// Fetches the raw OSM data through the Overpass API. RUN MANUALLY ONLY:
//   npm run osm:fetch
// Build and analysis read the stored file only, offline.
//
// The box is larger in the north than first intended (51.356 instead of
// 51.354) because the zoo grounds reach up to 51.3548.
import { readFile, rename, writeFile } from 'node:fs/promises';

const ENDPOINT = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const TARGET = new URL('../data/osm/overpass-raw.json', import.meta.url);
const query = await readFile(new URL('./overpass.ql', import.meta.url), 'utf8');

const response = await fetch(ENDPOINT, {
  method: 'POST',
  headers: { 'User-Agent': 'zoopfad-datencheck/0.1' },
  body: new URLSearchParams({ data: query }),
  signal: AbortSignal.timeout(120_000),
});
if (!response.ok) throw new Error(`Overpass answers with HTTP ${response.status}`);

const text = await response.text();
const data = JSON.parse(text);
// Overpass reports timeouts with HTTP 200 and a "remark".
if (data.remark) throw new Error(`Overpass remark: ${data.remark}`);
const ways = data.elements.filter((e) => e.type === 'way');
if (!ways.length || !ways.every((w) => Array.isArray(w.nodes))) {
  throw new Error('Response without ways or node ids, the old file is kept');
}
if (!data.elements.some((e) => e.type === 'relation' && e.tags?.tourism === 'zoo')) {
  throw new Error('Zoo grounds (tourism=zoo) missing, the old file is kept');
}

const temp = new URL(TARGET.href + '.tmp');
await writeFile(temp, text);
await rename(temp, TARGET);
console.log(`${data.elements.length} elements, ${ways.length} Ways, ` +
  `${(text.length / 1e6).toFixed(1)} MB, OSM as of ${data.osm3s.timestamp_osm_base}`);
