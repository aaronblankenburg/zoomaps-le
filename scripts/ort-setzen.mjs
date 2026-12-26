#!/usr/bin/env node
// Übernimmt eine Änderung aus dem Bearbeitungsmodus (JSON über stdin) in data/tiere.json
// und baut die Karte neu. Wird vom Entwicklungsserver aufgerufen, siehe vite.config.ts.
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { ladeOsm } from './lib/osm.mjs';
import { TIERE, aendere, schreibeTiere, wegfinder } from './lib/tiere.mjs';

const lies = async (u) => JSON.parse(await readFile(u, 'utf8'));
try {
  const a = JSON.parse(await text(process.stdin));
  const [{ tiere }, graph, { grenze }, osm] = await Promise.all([lies(TIERE), lies(new URL('graph.json', TIERE)), lies(new URL('karte.json', TIERE)), ladeOsm()]);
  const i = tiere.findIndex((t) => t.id === a.id);
  if (i < 0) throw new Error('Unbekanntes Tier');
  tiere[i] = aendere(tiere[i], a, { grenze, graph, wege: wegfinder(osm, graph) });
  await schreibeTiere(tiere);
  await import('./karte.mjs');
  console.log(JSON.stringify(tiere[i]));
} catch (f) {
  console.error(f.message);
  process.exitCode = 1;
}
