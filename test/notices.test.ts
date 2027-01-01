import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { noticesFor, type Notice } from '../src/lib/notices.ts';
import { TEXTS } from '../src/english.ts';

const readJson = (d: string) => JSON.parse(readFileSync(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const { notices } = readJson('notices') as { notices: Notice[] };

test('Notices: shown up to and including the last day, zoo time, each once', () => {
  const l = [{ text: 'a', until: '2027-01-25', places: ['x', 'y'] }, { text: 'b', places: ['y'] }];
  assert.deepEqual(noticesFor(l, ['x', 'y'], new Date('2027-01-25T23:30:00+01:00')), ['a', 'b']);
  assert.deepEqual(noticesFor(l, ['x', 'y'], new Date('2027-01-26T00:10:00+01:00')), ['b']);
  assert.deepEqual(noticesFor(l, ['z'], new Date('2027-01-01T12:00:00+01:00')), []);
});

test('Notices in the data: known places, translated', () => {
  const ids = new Set([...readJson('animals').animals, ...readJson('facilities').facilities].map((e: { id: string }) => e.id));
  for (const n of notices) {
    assert.ok(TEXTS[n.text], n.text);
    assert.ok(n.places.length);
    for (const id of n.places) assert.ok(ids.has(id), id);
  }
});
