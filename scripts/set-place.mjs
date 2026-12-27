#!/usr/bin/env node
// Applies a change from the edit mode (JSON via stdin) to data/animals.json
// or data/facilities.json and rebuilds the map. Called by the dev server, see vite.config.ts.
import { readFile } from 'node:fs/promises';
import { text } from 'node:stream/consumers';
import { loadOsm } from './lib/osm.mjs';
import { FACILITIES, ANIMALS, applyChange, writeOut, pathfinder } from './lib/animals.mjs';

const readJson = async (u) => JSON.parse(await readFile(u, 'utf8'));
try {
  const a = JSON.parse(await text(process.stdin));
  const [{ animals }, { facilities }, graph, { boundary }, osm] = await Promise.all([readJson(ANIMALS), readJson(FACILITIES), readJson(new URL('graph.json', ANIMALS)), readJson(new URL('map.json', ANIMALS)), loadOsm()]);
  const [file, list] = animals.some((t) => t.id === a.id) ? [ANIMALS, animals] : [FACILITIES, facilities];
  const i = list.findIndex((t) => t.id === a.id);
  if (i < 0) throw new Error('Unbekannter Eintrag');
  list[i] = applyChange(list[i], a, { boundary, paths: pathfinder(osm, graph) });
  await writeOut(file, list);
  await import('./map.mjs');
  console.log(JSON.stringify(list[i]));
} catch (f) {
  console.error(f.message);
  process.exitCode = 1;
}
