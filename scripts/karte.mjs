#!/usr/bin/env node
// Baut data/karte.json: schlanke Kartenebenen für die App aus zoo.geojson und graph.json.
import { readFile, writeFile } from 'node:fs/promises';

const lies = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const [zoo, graph, { tiere }] = await Promise.all(['osm/zoo.geojson', 'graph.json', 'zooplan-abgleich.json'].map(lies));

const rund = (c) => (typeof c[0] === 'number' ? c.map((x) => +x.toFixed(6)) : c.map(rund));
const f = (geometry, properties) => ({ type: 'Feature', geometry: { ...geometry, coordinates: rund(geometry.coordinates) }, properties });
const namen = new Map();
for (const t of tiere) for (const ref of t.osm) namen.set(ref, [...(namen.get(ref) ?? []), t.name.replace(/ \(.*\)$/, '')]);

const flaechen = [], punkte = [], wege = [];
let grenze;
for (const { geometry: g, properties: p } of zoo.features) {
  if (p.art === 'grenze') { grenze = rund(g.coordinates[0]); continue; }
  if (p.art === 'weg') { if (p.flaeche && p.klasse === 'besucher') flaechen.push(f({ type: 'Polygon', coordinates: [g.coordinates] }, { art: 'platz' })); continue; }
  // Ganze Themenwelten enthalten Wege und andere Gehege, sind also selbst keines.
  if (p.tags.tourism === 'attraction' && g.type !== 'Point') continue;
  // Nur Namen aus dem Abgleich, damit alles Beschriftete auch zu finden ist.
  const name = namen.get(p.osm)?.join(', ');
  if (g.type === 'Point') punkte.push(f(g, { art: p.art, ...(p.art !== 'wc' && name && { name }) }));
  else if (g.type === 'Polygon') {
    if (p.art === 'wc') { const r = g.coordinates[0].slice(1); punkte.push(f({ type: 'Point', coordinates: [0, 1].map((i) => r.reduce((x, q) => x + q[i], 0) / r.length) }, { art: 'wc' })); }
    flaechen.push(f(g, { art: p.art === 'wc' ? 'gebaeude' : p.art, ...(p.art !== 'gebaeude' && p.art !== 'wasser' && p.art !== 'wc' && name && { name }) }));
  }
}
for (const k of graph.kanten) {
  if (k.gesperrt || k.id.includes('/quer')) continue;
  wege.push(f({ type: 'LineString', coordinates: k.geometrie }, { treppe: k.treppe, innen: k.innen }));
}
const fc = (features) => ({ type: 'FeatureCollection', features });
await writeFile(new URL('../data/karte.json', import.meta.url),
  JSON.stringify({ quelle: '© OpenStreetMap-Mitwirkende, ODbL 1.0', stand: graph.meta.osm_stand, grenze, flaechen: fc(flaechen), punkte: fc(punkte), wege: fc(wege) }) + '\n');
console.log(`Karte: ${flaechen.length} Flächen, ${punkte.length} Punkte, ${wege.length} Wege`);
