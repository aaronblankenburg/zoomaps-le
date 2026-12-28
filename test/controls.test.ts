import test from 'node:test';
import assert from 'node:assert/strict';
import { search } from '../src/lib/search.ts';
import { assess, circle, distanceToZoo } from '../src/lib/position.ts';
import { haversine, type Point } from '../src/lib/geo.ts';

const e = (name: string, zone = 'Afrika') => ({ name, zone });
const all = [e('Löwe'), e('Seelöwe', 'Südamerika'), e('Kalifornischer Seelöwe', 'Südamerika'), e('Zebra'), e('Großer Ameisenbär', 'Südamerika')];
const names = (q: string) => search(all, q).map((x) => x.name);

test('Search: umlauts, order, zone', () => {
  for (const q of ['Löwe', 'loewe', 'lowe', ' LÖWE ']) assert.equal(names(q)[0], 'Löwe', q);
  assert.equal(names('löwe').length, 3);
  for (const q of ['lö', 'loe']) assert.deepEqual(search([e('Loris'), e('Löwe')], q).map((x) => x.name), ['Löwe'], q);
  assert.deepEqual(names('grosser'), ['Großer Ameisenbär']);
  assert.deepEqual(names('ameisenbaer'), ['Großer Ameisenbär']);
  assert.equal(names('südam').length, 3);
  assert.deepEqual(names('xyz'), []);
  assert.equal(names('').length, 5);
});

test('Position: good, inaccurate, outside', () => {
  const P = (x: number, y: number): Point => [12.37 + x / 69450, 51.35 + y / 111195];
  const ring = [P(0, 0), P(100, 0), P(100, 100), P(0, 100), P(0, 0)];
  assert.equal(assess({ point: P(50, 50), accuracy: 10 }, ring, 40, 100), 'good');
  assert.equal(assess({ point: P(50, 50), accuracy: 90 }, ring, 40, 100), 'inaccurate');
  assert.equal(assess({ point: P(-95, 50), accuracy: 10 }, ring, 40, 100), 'good', 'within the buffer it is a measuring error');
  assert.equal(assess({ point: P(-105, 50), accuracy: 10 }, ring, 40, 100), 'outside');
  assert.equal(assess({ point: P(-105, 50), accuracy: 200 }, ring, 40, 100), 'inaccurate', 'may still be inside');
  assert.equal(distanceToZoo(P(50, 50), ring), 0);
  assert.ok(Math.abs(distanceToZoo(P(-50, 50), ring) - 50) < 0.5);
  for (const q of circle(P(0, 0), 25)) assert.ok(Math.abs(haversine(P(0, 0), q) - 25) < 0.1);
});
