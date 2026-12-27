import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aufKante, finde, wegeAb, type Graph } from '../src/lib/route.ts';
import { planeTour, waehlePunkte, type Halt, type Wege } from '../src/lib/tour.ts';

const lies = async (d: string) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const graph = await lies('graph') as Graph;
const roh = await lies('tiere');
const tiere = (Array.isArray(roh) ? roh : Object.values(roh).find(Array.isArray)) as { id: string; sichtpunkte: { lon: number; lat: number }[] }[];
let z = 5;
const zufall = () => (z = (z * 16807) % 2147483647) / 2147483647;
const alle = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => alle(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));

function auswahl(n: number, rollen = false) {
  const wahl = tiere.filter((t) => t.sichtpunkte.length).map((t) => ({ t, x: zufall() })).sort((a, b) => a.x - b.x).slice(0, n);
  const lage = (p: { lon: number; lat: number }) => aufKante(graph, [p.lon, p.lat], { max: 300, rollen })!;
  const je = wahl.map(({ t }) => t.sichtpunkte.map(lage)), l = je.flat();
  const start = lage({ lon: 12.3725, lat: 51.3485 });
  let nr = 0;
  const halte: Halt[] = je.map((p) => ({ punkte: p.map(() => nr++), zeiten: [], dauer: 10 }));
  const wege: Wege = [start, ...l].map((a) => { const ab = wegeAb(graph, a, { rollen }); return l.map(ab); });
  return { halte, wege, l, start };
}

test('Ein Suchlauf für alle Ziele misst dasselbe wie die Route', () => {
  for (const rollen of [false, true]) {
    const { wege, l, start } = auswahl(12, rollen);
    [start, ...l].forEach((a, i) => l.forEach((b, j) => {
      const r = finde(graph, [a], [b], { rollen });
      assert.equal(!!r, !!wege[i][j]);
      if (r) assert.ok(Math.abs(r.meter - wege[i][j]!.meter) < 0.01, `${i} ${j}: ${r.meter} ${wege[i][j]!.meter}`);
    }));
  }
});

test('Sichtpunkte: die ganze Strecke ist am kürzesten, nicht der nächste Abschnitt', () => {
  let nah = 0, ganz = 0;
  for (let lauf = 0; lauf < 40; lauf++) {
    const { halte, wege } = auswahl(6);
    const { wert, punkte } = waehlePunkte(halte, wege);
    const laenge = (p: number[]) => p.reduce((x, q, i) => x + wege[i ? p[i - 1] + 1 : 0][q]!.wert, 0);
    const moeglich = halte.reduce<number[][]>((v, h) => v.flatMap((a) => h.punkte.map((p) => [...a, p])), [[]]);
    assert.ok(Math.abs(wert - Math.min(...moeglich.map(laenge))) < 0.01);
    assert.ok(Math.abs(laenge(punkte as number[]) - wert) < 0.01);
    // So war es vorher: immer der nächste Sichtpunkt.
    const naechste = halte.reduce<number[]>((a, h) => [...a, h.punkte.reduce((x, p) => (wege[a.length ? a.at(-1)! + 1 : 0][p]!.wert < wege[a.length ? a.at(-1)! + 1 : 0][x]!.wert ? p : x))], []);
    nah += laenge(naechste); ganz += wert;
    assert.ok(wert <= laenge(naechste) + 0.01);
  }
  assert.ok(ganz < nah);
});

test('Reihenfolge und Sichtpunkte zusammen: höchstens 3 % über dem Optimum', () => {
  for (let lauf = 0; lauf < 15; lauf++) {
    const { halte, wege } = auswahl(6), ende = halte.pop()!;
    const wert = (t: number[]) => waehlePunkte([...t.map((i) => halte[i]), ende], wege).wert;
    const t = planeTour(halte, wege, ende);
    assert.ok(wert(t) <= 1.03 * Math.min(...alle([...halte.keys()]).map(wert)), `${lauf}`);
  }
});

test('Unerreichbares wird übersprungen, ein Termin geht vor einem kürzeren Weg', () => {
  const w = (m: number) => ({ wert: m, meter: m });
  // Sichtpunkte 0 | 1, 2 | 3. Über 1 ist es insgesamt kürzer, über 2 ist man früher da.
  const wege: Wege = [[null, w(300), w(100), w(900)], [null, null, null, null], [null, null, null, w(100)], [null, null, null, w(400)], [null, null, null, null]];
  const halte = (zeiten: number[]): Halt[] => [[0], [1, 2], [3]].map((punkte, i) => ({ punkte, zeiten: i === 1 ? zeiten : [], dauer: 10 }));
  assert.deepEqual(waehlePunkte(halte([]), wege).punkte, [null, 1, 3]);
  const zeit = { start: 600, schluss: 1000, jeMin: 50 };
  assert.deepEqual(waehlePunkte(halte([606]), wege, zeit).punkte, [null, 2, 3]);
  assert.deepEqual(waehlePunkte(halte([640]), wege, zeit).punkte, [null, 1, 3]);
});
