import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { HINWEISE, NAMEN, TEXTE } from '../src/englisch.ts';

const lies = (d: string) => readFile(new URL(`../${d}`, import.meta.url), 'utf8');
const fehlt = (l: Iterable<string>) => [...new Set(l)].filter((s) => !(s in TEXTE) && !(s in NAMEN));

test('Englisch: jeder Name, Bereich und Hinweis aus den Daten', async () => {
  const [{ tiere }, { einrichtungen }, { termine }] = (await Promise.all(['tiere', 'einrichtungen', 'termine'].map((d) => lies(`data/${d}.json`)))).map((s) => JSON.parse(s));
  assert.deepEqual(fehlt([...tiere, ...einrichtungen].flatMap((e) => (e.bereich ? [e.name, e.bereich] : [e.name]))), []);
  assert.deepEqual(fehlt(termine.flatMap((x: { name: string; wo: string }) => [x.name, x.wo])), []);
  for (const e of [...tiere, ...einrichtungen]) assert.equal(HINWEISE.reduce((s, [de]) => s.replaceAll(de, ''), e.hinweis).trim(), '', e.name);
});

test('Englisch: jeder Text in Code und Seite', async () => {
  const code = (await Promise.all(['main', 'listen', 'karte', 'daten'].map((d) => lies(`src/${d}.ts`)))).join('\n');
  // Alle Zeichenketten in Aufrufen von t(...), auch in Fallunterscheidungen.
  const texte = [...code.matchAll(/\bt\((?:[^'()]*(?:\([^()]*\))?[^'()]*\? *)?'([^']+)'(?: *: *(?:\w+ \? *'([^']+)' *: *)?'([^']+)')?/g)].flatMap((m) => m.slice(1).filter(Boolean));
  assert.ok(texte.length > 60, `${texte.length}`);
  assert.deepEqual(fehlt(texte), []);
  const seite = (await lies('index.html')).replace(/<head>[^]*<\/head>|<script[^]*?<\/script>/g, '').replaceAll('&amp;', '&');
  const eigen = new Set(['ODbL', 'dl-de/by-2-0', 'MapLibre GL JS', 'Chelsea Market', '.', ',', 'ℹ️']);
  const sichtbar = [...seite.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter((s) => /\p{L}|\d/u.test(s) && !eigen.has(s));
  assert.deepEqual(fehlt([...sichtbar, ...[...seite.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g)].map((m) => m[1])]), []);
});
