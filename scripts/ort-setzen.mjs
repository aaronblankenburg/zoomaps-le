#!/usr/bin/env node
// Übernimmt eine Änderung aus dem Bearbeitungsmodus (JSON über stdin) in data/tiere.json
// oder data/einrichtungen.json und baut die Karte neu. Wird vom Entwicklungsserver aufgerufen, siehe vite.config.ts.
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { ladeOsm } from './lib/osm.mjs';
import { EINRICHTUNGEN, TIERE, aendere, schreibe, wegfinder } from './lib/tiere.mjs';

const lies = async (u) => JSON.parse(await readFile(u, 'utf8'));
try {
  const a = JSON.parse(await text(process.stdin));
  const [{ tiere }, { einrichtungen }, graph, { grenze }, osm] = await Promise.all([lies(TIERE), lies(EINRICHTUNGEN), lies(new URL('graph.json', TIERE)), lies(new URL('karte.json', TIERE)), ladeOsm()]);
  const [datei, liste] = tiere.some((t) => t.id === a.id) ? [TIERE, tiere] : [EINRICHTUNGEN, einrichtungen];
  const i = liste.findIndex((t) => t.id === a.id);
  if (i < 0) throw new Error('Unbekannter Eintrag');
  liste[i] = aendere(liste[i], a, { grenze, graph, wege: wegfinder(osm, graph) });
  await schreibe(datei, liste);
  await import('./karte.mjs');
  console.log(JSON.stringify(liste[i]));
} catch (f) {
  console.error(f.message);
  process.exitCode = 1;
}
