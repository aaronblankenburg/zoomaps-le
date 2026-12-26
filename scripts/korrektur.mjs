#!/usr/bin/env node
// Legt eine Korrektur für einen ganzen OSM-Weg an und kopiert dafür dessen Geometrie:
//   npm run korrektur -- 36328225 gesperrt=true "Baustelle, vor Ort geprüft"
import { readFile, writeFile } from 'node:fs/promises';
import { ladeOsm, punkt } from './lib/osm.mjs';
import { ladeWege } from './lib/wege.mjs';

const [id, ...rest] = process.argv.slice(2);
const werte = {}, text = [];
for (const r of rest) {
  const m = r.match(/^(treppe|innen|einbahn|gesperrt|saisonal)=(true|false|-?1|0)$/);
  if (m) werte[m[1]] = JSON.parse(m[2]); else text.push(r);
}
const osm = await ladeOsm();
if (!ladeWege(osm).wege.some((w) => w.ref === `way/${id}`) || !Object.keys(werte).length || !text.length) {
  console.error('Aufruf: npm run korrektur -- <Way-ID im Zoo> <attribut>=<wert> "<Hinweis>"\nAttribute: treppe, innen, gesperrt, saisonal (true/false), einbahn (0, 1, -1)');
  process.exit(1);
}
const datei = new URL('../data/korrekturen.geojson', import.meta.url);
const k = JSON.parse(await readFile(datei, 'utf8'));
k.features.push({
  type: 'Feature',
  properties: { aktion: 'aendern', ...werte, hinweis: text.join(' '), osm: `way/${id}`, datum: new Date().toISOString().slice(0, 10) },
  geometry: { type: 'LineString', coordinates: osm.way.get(+id).nodes.map((n) => punkt(osm, n)) },
});
await writeFile(datei, JSON.stringify(k, null, 1) + '\n');
console.log(`Korrektur ${k.features.length} gespeichert. Jetzt: npm run graph`);
