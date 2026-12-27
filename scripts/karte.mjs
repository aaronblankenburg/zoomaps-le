#!/usr/bin/env node
// Baut data/karte.json: schlanke Kartenebenen für die App aus zoo.geojson und graph.json.
import { readFile, writeFile } from 'node:fs/promises';
import { imRing } from '../src/lib/geo.ts';
import { slug } from './lib/slug.mjs';

const lies = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const [zoo, graph, { tiere }, { tiere: ziele }] = await Promise.all(['osm/zoo.geojson', 'graph.json', 'zooplan-abgleich.json', 'tiere.json'].map(lies));

const rund = (c) => (typeof c[0] === 'number' ? c.map((x) => +x.toFixed(6)) : c.map(rund));
const f = (geometry, properties) => ({ type: 'Feature', geometry: { ...geometry, coordinates: rund(geometry.coordinates) }, properties });
// Zu jedem OSM-Objekt: Beschriftung, Themenwelt und die Tiere, die man dort auswählen kann.
const zuordnung = new Map([['way/760560327', { name: 'Gondwanaland', bereich: 'Gondwanaland', tiere: ['gondwanaland'] }]]);
const eintrag = new Map(ziele.map((z) => [z.id, z]));
for (const t of tiere) for (const ref of t.osm) {
  if (t.bereich === 'Gondwanaland') continue;
  // Tiere mit eigenen Orten stehen dort. Das Gehege behält nur seine Farbe.
  if (eintrag.get(slug(t.name))?.orte) { zuordnung.set(ref, { bereich: t.bereich, ...zuordnung.get(ref) }); continue; }
  const e = zuordnung.get(ref) ?? { bereich: t.bereich };
  const kurz = t.name.replace(/ \(.*\)$/, '');
  zuordnung.set(ref, { ...e, name: e.name ? `${e.name}, ${kurz}` : kurz, tiere: [...e.tiere ?? [], slug(t.name)] });
}

const flaechen = [], punkte = [], wege = [];
let grenze;
for (const { geometry: g, properties: p } of zoo.features) {
  if (p.art === 'grenze') { grenze = rund(g.coordinates[0]); continue; }
  if (p.art === 'weg') continue;
  // Ganze Themenwelten enthalten Wege und andere Gehege, sind also selbst keines.
  if (p.tags.tourism === 'attraction' && g.type !== 'Point') continue;
  // Nur Namen aus dem Abgleich, damit alles Beschriftete auch zu finden ist.
  const mehr = zuordnung.get(p.osm) ?? {};
  // Toiletten stehen in einrichtungen.json.
  if (g.type === 'Point') { if (p.art !== 'wc') punkte.push(f(g, { art: p.art, ...mehr })); }
  else if (g.type === 'Polygon') {
    flaechen.push(f(g, { art: p.art === 'wc' ? 'gebaeude' : p.art, ...mehr }));
  }
}
// Tiere ohne eigenes OSM-Objekt erscheinen an ihrem ungefähren Sichtpunkt.
for (const t of tiere) {
  const s = t.lage && !t.osm.length && !eintrag.get(slug(t.name))?.orte && eintrag.get(slug(t.name))?.sichtpunkte[0];
  if (s) punkte.push(f({ type: 'Point', coordinates: [s.lon, s.lat] }, { art: 'gehege', name: t.name.replace(/^Tiere im /, ''), bereich: t.bereich, tiere: [slug(t.name)] }));
}
// Von Hand gesetzte Orte und die Plätze in der Halle.
for (const z of ziele) for (const o of z.orte ?? []) {
  punkte.push(f({ type: 'Point', coordinates: [o.lon, o.lat] }, { art: 'gehege', name: z.name.replace(/ \(.*\)$/, '').replace(/^Tiere im /, ''), bereich: z.bereich, tiere: [z.id] }));
}
// Gehege ohne eigenen Eintrag gehören zur Themenwelt der Tiere, die als Punkt darin liegen (Savanne).
for (const g of flaechen) {
  if (g.properties.art !== 'gehege' || g.properties.bereich) continue;
  const tier = punkte.find((p) => p.properties.bereich && imRing(p.geometry.coordinates, g.geometry.coordinates[0]));
  if (tier) g.properties.bereich = tier.properties.bereich;
}
// Beete und Becken auf einem Platz bleiben als Loch sichtbar.
for (const p of graph.plaetze) flaechen.push(f({ type: 'Polygon', coordinates: [p.ring, ...p.hindernisse.filter((h) => h.every((q) => imRing(q, p.ring)))] }, { art: 'platz' }));
for (const k of graph.kanten) {
  // Umriss, Querkanten und Wege auf einem Platz gehen in seiner Fläche auf.
  if (k.gesperrt || (k.platz !== undefined && !k.treppe)) continue;
  wege.push(f({ type: 'LineString', coordinates: k.geometrie }, { treppe: k.treppe, innen: k.innen }));
}
const fc = (features) => ({ type: 'FeatureCollection', features });
await writeFile(new URL('../data/karte.json', import.meta.url),
  JSON.stringify({ quelle: '© OpenStreetMap-Mitwirkende, ODbL 1.0', stand: graph.meta.osm_stand, grenze, flaechen: fc(flaechen), punkte: fc(punkte), wege: fc(wege) }) + '\n');
console.log(`Karte: ${flaechen.length} Flächen, ${punkte.length} Punkte, ${wege.length} Wege`);
