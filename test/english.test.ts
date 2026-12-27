import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { HINTS, NAMES, TEXTS } from '../src/english.ts';

const readText = (d: string) => readFile(new URL(`../${d}`, import.meta.url), 'utf8');
const missing = (l: Iterable<string>) => [...new Set(l)].filter((s) => !(s in TEXTS) && !(s in NAMES));

test('English: every name, zone and hint from the data', async () => {
  const [{ animals }, { facilities }, { sessions }] = (await Promise.all(['animals', 'facilities', 'sessions'].map((d) => readText(`data/${d}.json`)))).map((s) => JSON.parse(s));
  assert.deepEqual(missing([...animals, ...facilities].flatMap((e) => (e.zone ? [e.name, e.zone] : [e.name]))), []);
  assert.deepEqual(missing(sessions.flatMap((x: { name: string; where: string }) => [x.name, x.where])), []);
  for (const e of [...animals, ...facilities]) assert.equal(HINTS.reduce((s, [de]) => s.replaceAll(de, ''), e.hint).trim(), '', e.name);
});

test('English: every text in code and page', async () => {
  const code = (await Promise.all(['main', 'lists', 'encyclopedia', 'map', 'data'].map((d) => readText(`src/${d}.ts`)))).join('\n');
  // All strings in calls of t(...), including those in conditionals.
  const texts = [...code.matchAll(/\bt\((?:[^'()]*(?:\([^()]*\))?[^'()]*\? *)?'([^']+)'(?: *: *(?:\w+ \? *'([^']+)' *: *)?'([^']+)')?/g)].flatMap((m) => m.slice(1).filter(Boolean));
  assert.ok(texts.length > 60, `${texts.length}`);
  assert.deepEqual(missing(texts), []);
  const page = (await readText('index.html')).replace(/<head>[^]*<\/head>|<script[^]*?<\/script>/g, '').replaceAll('&amp;', '&');
  const own = new Set(['ODbL', 'dl-de/by-2-0', 'MapLibre GL JS', 'Chelsea Market', '.', ',', 'ℹ️']);
  const visible = [...page.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter((s) => /\p{L}|\d/u.test(s) && !own.has(s));
  assert.deepEqual(missing([...visible, ...[...page.matchAll(/(?:aria-label|title|placeholder)="([^"]+)"/g)].map((m) => m[1])]), []);
});
