#!/usr/bin/env node
// Holt die OSM-Rohdaten über die Overpass API. NUR MANUELL AUSFÜHREN:
//   npm run osm:holen
// Build und Auswertung lesen ausschließlich die abgelegte Datei, ohne Netz.
//
// Die Box ist im Norden größer als ursprünglich vorgesehen (51.356 statt
// 51.354), weil das Zoogelände bis 51.3548 reicht.
import { readFile, rename, writeFile } from 'node:fs/promises';

const ENDPUNKT = process.env.OVERPASS_URL ?? 'https://overpass-api.de/api/interpreter';
const ZIEL = new URL('../data/osm/overpass-roh.json', import.meta.url);
const abfrage = await readFile(new URL('./overpass.ql', import.meta.url), 'utf8');

const antwort = await fetch(ENDPUNKT, {
  method: 'POST',
  headers: { 'User-Agent': 'tierpfad-datencheck/0.1' },
  body: new URLSearchParams({ data: abfrage }),
  signal: AbortSignal.timeout(120_000),
});
if (!antwort.ok) throw new Error(`Overpass antwortet mit HTTP ${antwort.status}`);

const text = await antwort.text();
const daten = JSON.parse(text);
// Overpass meldet Timeouts mit HTTP 200 und einem "remark".
if (daten.remark) throw new Error(`Overpass-Hinweis: ${daten.remark}`);
const ways = daten.elements.filter((e) => e.type === 'way');
if (!ways.length || !ways.every((w) => Array.isArray(w.nodes))) {
  throw new Error('Antwort ohne Ways oder ohne Node-IDs, alte Datei bleibt erhalten');
}
if (!daten.elements.some((e) => e.type === 'relation' && e.tags?.tourism === 'zoo')) {
  throw new Error('Zoogelände (tourism=zoo) fehlt, alte Datei bleibt erhalten');
}

const temp = new URL(ZIEL.href + '.tmp');
await writeFile(temp, text);
await rename(temp, ZIEL);
console.log(`${daten.elements.length} Elemente, ${ways.length} Ways, ` +
  `${(text.length / 1e6).toFixed(1)} MB, OSM-Stand ${daten.osm3s.timestamp_osm_base}`);
