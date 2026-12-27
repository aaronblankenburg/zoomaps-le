import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const readJson = async (d) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const [{ species }, { animals }, openIssues] = [await readJson('species'), await readJson('animals'), await readFile(new URL('../data/OPEN_ISSUES.md', import.meta.url), 'utf8')];
const targets = new Map(animals.map((t) => [t.id, t]));

test('Species: unique, correctly assigned, complete', () => {
  assert.equal(new Set(species.map((a) => a.id)).size, species.length);
  for (const a of species) {
    assert.ok(a.name && a.name_en && a.scientific && a.zone, a.id);
    assert.doesNotMatch(a.name + a.name_en, /&\w+;|\u00ad/, a.id);
    assert.match(a.group, /^(Säugetier|Vogel|Reptil|Amphibie|Fisch|Wirbelloses)$/, a.id);
    if (a.target) assert.equal(targets.get(a.target)?.zone, a.zone, a.id);
    // Whoever carries the id of a target must also be found there.
    if (targets.has(a.id)) assert.equal(a.target, a.id);
  }
});
test('Profiles: bilingual, short, with a source', () => {
  const withText = species.filter((a) => a.text || a.facts);
  assert.ok(withText.length >= 10);
  for (const a of withText) {
    assert.ok(a.sources.some((q) => !q.includes('wikidata')), `${a.id}: source missing`);
    for (const f of [a.text, ...Object.values(a.facts ?? {})].filter(Boolean)) { assert.equal(f.length, 2, a.id); assert.ok(f.every((x) => x.trim()), a.id); }
    if (a.text) assert.ok(a.text.every((x) => x.length <= 240), `${a.id}: ${a.text.map((x) => x.length)}`);
    for (const [k, [de]] of Object.entries(a.facts ?? {})) assert.ok(['habitat', 'size', 'weight', 'diet'].includes(k) && de.length <= 70, `${a.id} ${k}`);
  }
});
test('Every animal target has a species or is listed in OPEN_ISSUES.md', () => {
  const without = animals.filter((t) => !species.some((a) => a.target === t.id)).map((t) => t.name).filter((n) => !openIssues.includes(`Ohne Artangabe: ${n}`));
  assert.deepEqual(without, []);
});
