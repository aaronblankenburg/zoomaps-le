#!/usr/bin/env node
// Baut data/graph.json aus OSM-Rohdaten und data/korrekturen.geojson (ohne Netz).
import { readFile, writeFile } from 'node:fs/promises';
import { AUSGANG, EINGANG, GONDWANALAND, baueGraph } from './lib/graph.mjs';
import { ladeOsm, punkt } from './lib/osm.mjs';
import { ladeWege } from './lib/wege.mjs';

const lies = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const osm = await ladeOsm();
const { wege } = ladeWege(osm);
const linie = (w) => w.nodes.map((n) => punkt(osm, n));
const graph = baueGraph(wege, {
  korrekturen: await lies('korrekturen.geojson'),
  notausgaenge: new Set([...osm.node.values()].filter((n) => n.tags.entrance === 'emergency').map((n) => n.id)),
  hindernisse: [...osm.way.values()]
    .filter((w) => w.nodes[0] === w.nodes.at(-1) && ((w.tags.building && w.tags.building !== 'roof') || w.tags.natural === 'water' || w.tags.landuse === 'basin' || w.tags.attraction === 'animal'))
    .map(linie),
  hallen: [linie(osm.way.get(GONDWANALAND))],
});

const zeilen = (o) => o.map((x) => ' ' + JSON.stringify(x)).join(',\n');
const kopf = { quelle: '© OpenStreetMap-Mitwirkende, ODbL 1.0', osm_stand: osm.stand, eingang: String(EINGANG), ausgang: String(AUSGANG) };
const knoten = Object.entries(graph.knoten).map(([id, p]) => ` ${JSON.stringify(id)}:${JSON.stringify(p)}`).join(',\n');
await writeFile(new URL('../data/graph.json', import.meta.url),
  `{"meta":${JSON.stringify(kopf)},\n"knoten":{\n${knoten}\n},\n"plaetze":[\n${zeilen(graph.plaetze)}\n],\n"kanten":[\n${zeilen(graph.kanten)}\n]}\n`);

const m = (f) => Math.round(graph.kanten.filter(f).reduce((x, k) => x + k.laenge, 0));
console.log(`${Object.keys(graph.knoten).length} Knoten, ${graph.kanten.length} Kanten; offen ${m((k) => !k.gesperrt)} m, ` +
  `gesperrt ${m((k) => k.gesperrt)} m, innen ${m((k) => k.innen)} m, Treppen ${m((k) => k.treppe)} m, Einbahn ${m((k) => k.einbahn)} m, ` +
  `quer über Plätze ${m((k) => k.id.includes('/quer'))} m`);
const gruende = new Map();
for (const k of graph.kanten) if (k.gesperrt) gruende.set(k.grund, [...(gruende.get(k.grund) ?? []), k.id]);
for (const [g, ids] of gruende) console.log(`  gesperrt, ${g}: ${ids.join(', ')}`);
console.log(`  ohne Verbindung zum Eingang verworfen: ${graph.verworfen.map((k) => k.id).join(', ') || 'keine'}`);
