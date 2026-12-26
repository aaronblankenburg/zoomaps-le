import test from 'node:test';
import assert from 'node:assert/strict';
import { suche } from '../src/lib/suche.ts';
import { beurteile, kreis } from '../src/lib/standort.ts';
import { haversine, type Punkt } from '../src/lib/geo.ts';

const e = (name: string, bereich = 'Afrika') => ({ name, bereich });
const alle = [e('Löwe'), e('Seelöwe', 'Südamerika'), e('Kalifornischer Seelöwe', 'Südamerika'), e('Zebra'), e('Großer Ameisenbär', 'Südamerika')];
const namen = (q: string) => suche(alle, q).map((x) => x.name);

test('Suche: Umlaute, Reihenfolge, Bereich', () => {
  for (const q of ['Löwe', 'loewe', 'lowe', ' LÖWE ']) assert.equal(namen(q)[0], 'Löwe', q);
  assert.equal(namen('löwe').length, 3);
  for (const q of ['lö', 'loe']) assert.deepEqual(suche([e('Loris'), e('Löwe')], q).map((x) => x.name), ['Löwe'], q);
  assert.deepEqual(namen('grosser'), ['Großer Ameisenbär']);
  assert.deepEqual(namen('ameisenbaer'), ['Großer Ameisenbär']);
  assert.equal(namen('südam').length, 3);
  assert.deepEqual(namen('xyz'), []);
  assert.equal(namen('').length, 5);
});

test('Standort: gut, ungenau, außerhalb', () => {
  const P = (x: number, y: number): Punkt => [12.37 + x / 69450, 51.35 + y / 111195];
  const ring = [P(0, 0), P(100, 0), P(100, 100), P(0, 100), P(0, 0)];
  assert.equal(beurteile({ punkt: P(50, 50), genauigkeit: 10 }, ring, 40), 'gut');
  assert.equal(beurteile({ punkt: P(50, 50), genauigkeit: 90 }, ring, 40), 'ungenau');
  assert.equal(beurteile({ punkt: P(-5, 50), genauigkeit: 10 }, ring, 40), 'gut');
  assert.equal(beurteile({ punkt: P(-50, 50), genauigkeit: 10 }, ring, 40), 'ausserhalb');
  for (const q of kreis(P(0, 0), 25)) assert.ok(Math.abs(haversine(P(0, 0), q) - 25) < 0.1);
});
