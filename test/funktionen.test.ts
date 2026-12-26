import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { istAlt, minuten, tagesplan, zooMinuten, type Termin } from '../src/lib/termine.ts';
import { geoeffnetAm, zeitlage, type Oeffnungszeiten } from '../src/lib/oeffnung.ts';
import { ordne } from '../src/lib/tour.ts';
import { beschreibe } from '../src/lib/wegtext.ts';
import type { Punkt } from '../src/lib/geo.ts';

const lies = async (d: string) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const { termine } = await lies('termine') as { termine: Termin[] };
const namen = (l: Termin[]) => l.map((t) => `${t.zeit} ${t.name}`);

test('Termine: Ziele bekannt, Zeiten gültig und sortiert', async () => {
  const ids = new Set([...(await lies('tiere')).tiere, ...(await lies('einrichtungen')).einrichtungen].map((t: { id: string }) => t.id));
  termine.forEach((t, i) => {
    assert.match(t.zeit, /^\d\d:\d\d$/);
    assert.ok(ids.has(t.ziel) && t.art.length && t.wo, t.name);
    if (i) assert.ok(minuten(t.zeit) >= minuten(termine[i - 1].zeit));
  });
});

test('Tagesplan: vorher, währenddessen, gleichzeitige, nach dem letzten', () => {
  const um = (z: string) => tagesplan(termine, minuten(z));
  assert.deepEqual(namen(um('08:00').naechste), ['10:00 Pinguine']);
  assert.equal(um('08:00').vorbei.length, 0);
  const p = um('14:00');
  assert.deepEqual(namen(p.laufend), ['14:00 Afrikanische Raubtiere', '14:00 Riesenotter']);
  assert.deepEqual(namen(p.naechste), ['14:30 Schabrackentapir', '14:30 Pinguine']);
  assert.equal(um('14:15').laufend.length, 0);
  const alle = um('13:40');
  assert.equal(alle.laufend.length + alle.naechste.length + alle.spaeter.length + alle.vorbei.length, termine.length);
  assert.deepEqual([um('16:00').naechste, um('16:00').spaeter], [[], []]);
});

test('Zoozeit gilt unabhängig von der Gerätezone, Sommer wie Winter; Alter der Daten', () => {
  assert.equal(zooMinuten(new Date('2026-12-26T13:05:00Z')), minuten('14:05'));
  assert.equal(zooMinuten(new Date('2026-07-01T12:05:00Z')), minuten('14:05'));
  assert.equal(zooMinuten(new Date('2026-12-26T23:10:00Z')), minuten('00:10'));
  assert.equal(istAlt('2026-12-26', new Date('2027-01-10')), false);
  assert.equal(istAlt('2026-12-26', new Date('2027-06-01')), true);
});

test('Tour: höchstens 3 % länger als das Optimum, Einbahn und Unerreichbares', () => {
  let z = 7;
  const zufall = () => (z = (z * 16807) % 2147483647) / 2147483647;
  const alle = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => alle(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));
  for (let lauf = 0; lauf < 20; lauf++) {
    const p = Array.from({ length: 7 }, () => [zufall(), zufall()]);
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) * (a[0] < b[0] ? 1.4 : 1);
    const k = p.map((a) => p.map((b) => d(a, b))), s = p.map((b) => d([0, 0], b));
    const l = (t: number[]) => t.reduce((x, y, i) => x + (i ? k[t[i - 1]][y] : s[y]), 0);
    const t = ordne(s, k);
    assert.deepEqual([...t].sort(), [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(l(t) <= 1.03 * Math.min(...alle([0, 1, 2, 3, 4, 5, 6]).map(l)) + 0.02, `${lauf}`);
  }
  assert.deepEqual(ordne([Infinity, 5, 1], [[0, Infinity, Infinity], [Infinity, 0, 1], [Infinity, 1, 0]]), [2, 1, 0]);
  assert.deepEqual(ordne([], []), []);
});

test('Wegbeschreibung: Richtung, Abbiegen, Zacken weg, Orientierung', () => {
  const P = (x: number, y: number): Punkt => [12.37 + x / 69450, 51.35 + y / 111195];
  const s = beschreibe([P(0, 0), P(1, 30), P(0, 60), P(0, 100), P(80, 100), P(80, 20)], [{ name: 'Löwe', punkt: P(3, 105) }, { name: 'Zebra', punkt: P(200, 0) }]);
  assert.deepEqual(s.map((x) => x.richtung), ['los', 'rechts', 'rechts']);
  assert.equal(s[0].himmel, 0);
  assert.deepEqual(s.map((x) => Math.round(x.meter / 10) * 10), [100, 80, 80]);
  assert.deepEqual(s.map((x) => x.bei), [undefined, 'Löwe', undefined]);
  assert.equal(beschreibe([P(0, 0), P(0, 50), P(-50, 50)])[1].richtung, 'links');
});

test('Öffnungszeiten: jeder Tag des Jahres genau einmal, Wechsel, Ausnahmen, Zeitlage', async () => {
  const z = await lies('oeffnungszeiten') as Oeffnungszeiten;
  for (let i = 0; i < 366; i++) {
    const d = new Date(Date.UTC(2028, 0, 1 + i, 11)), tag = d.toISOString().slice(5, 10);
    assert.equal(z.zeiten.filter((x) => x.von <= tag && tag <= x.bis).length, 1, tag);
  }
  const zu = (d: string) => geoeffnetAm(z, new Date(`${d}T12:00:00Z`)).zu;
  assert.deepEqual(['2027-03-20', '2027-03-21', '2027-04-30', '2027-05-01', '2027-09-30', '2027-10-01', '2027-10-31', '2027-11-01', '2026-12-24', '2026-12-25', '2026-12-31'].map(zu),
    ['17:00', '18:00', '18:00', '19:00', '19:00', '18:00', '18:00', '17:00', '15:00', '17:00', '15:00']);
  // Kurz nach Mitternacht in Leipzig zählt schon der neue Tag.
  assert.equal(geoeffnetAm(z, new Date('2027-04-30T22:30:00Z')).zu, '19:00');
  const lage = (d: string, geh: number, halte: number) => { const l = zeitlage(z, new Date(d), geh, halte); return [l.wann, l.zu, l.rest, l.urteil]; };
  assert.deepEqual(lage('2026-12-27T15:00:00+01:00', 40, 5), ['offen', '17:00', 80, 'reicht']);
  assert.deepEqual(lage('2026-12-27T16:00:00+01:00', 40, 5), ['offen', '17:00', 20, 'knapp']);
  assert.deepEqual(lage('2026-12-27T16:30:00+01:00', 40, 5), ['offen', '17:00', -10, 'zuviel']);
  assert.deepEqual(lage('2026-12-27T08:00:00+01:00', 40, 5), ['heute', '17:00', 440, 'reicht']);
  assert.deepEqual(lage('2026-12-30T17:00:00+01:00', 40, 5), ['morgen', '15:00', 320, 'reicht']);
});
