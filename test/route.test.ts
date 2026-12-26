import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { haversine, type Punkt } from '../src/lib/geo.ts';
import { aufKante, finde, gehminuten, type Graph, type Kante, type Lage } from '../src/lib/route.ts';

const P = (x: number, y: number): Punkt => [12.37 + x / 69450, 51.35 + y / 111195];
const laenge = (g: Punkt[]) => g.reduce((x, p, i) => (i ? x + haversine(g[i - 1], p) : 0), 0);
function graph(kanten: [string, string, Punkt[], Partial<Kante>?][]): Graph {
  const knoten: Record<string, Punkt> = {};
  return {
    knoten,
    kanten: kanten.map(([von, nach, geometrie, mehr], i) => {
      knoten[von] = geometrie[0]; knoten[nach] = geometrie.at(-1)!;
      return { id: `${i}`, von, nach, geometrie, laenge: laenge(geometrie), treppe: false, innen: false, einbahn: 0, gesperrt: false, saisonal: false, ...mehr };
    }),
  };
}
const auf = (g: Graph, p: Punkt, max = 30): Lage => { const l = aufKante(g, p, { max }); assert.ok(l); return l; };
const nah = (a: number, b: number, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} statt ${b}`);
// Quadrat 100 m: a unten links, b unten rechts, c oben rechts, d oben links
const [a, b, c, d] = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];
const quadrat = (ab: Partial<Kante> = {}) => graph([['a', 'b', [a, b], ab], ['b', 'c', [b, c]], ['c', 'd', [c, d]], ['d', 'a', [d, a]]]);

test('Dijkstra nimmt den kürzeren Weg und liefert passende Geometrie', () => {
  const g = quadrat();
  const r = finde(g, [auf(g, P(10, 0))], [auf(g, P(100, 40))])!;
  nah(r.meter, 130);
  nah(laenge(r.geometrie), 130);
  assert.equal(r.geometrie.length, 3);
});

test('Projektion teilt die Kante, springt nicht auf den Knoten; Abstand zählt mit', () => {
  const g = quadrat();
  const l = auf(g, P(30, 8));
  nah(l.m, 30); nah(l.abstand, 8);
  nah(finde(g, [l], [auf(g, P(60, 0))])!.meter, 38);
  assert.equal(aufKante(g, P(50, 50), { max: 30 }), null);
});

test('Gleiche Kante in beide Richtungen, mit Knick', () => {
  const g = graph([['x', 'y', [P(0, 0), P(50, 0), P(50, 50)]]]);
  const [s, z] = [auf(g, P(20, 0)), auf(g, P(50, 30))];
  for (const r of [finde(g, [s], [z])!, finde(g, [z], [s])!]) { nah(r.meter, 60); nah(laenge(r.geometrie), 60); assert.equal(r.geometrie.length, 3); }
  nah(finde(g, [s], [s])!.meter, 0);
});

test('Gleiche Kante gegen die Einbahn: einmal außen herum', () => {
  const g = quadrat({ einbahn: 1 });
  const [s, z] = [auf(g, P(70, 0)), auf(g, P(20, 0))];
  nah(finde(g, [z], [s])!.meter, 50);
  nah(finde(g, [s], [z])!.meter, 350);
  const h = quadrat({ einbahn: -1 });
  nah(finde(h, [auf(h, P(20, 0))], [auf(h, P(70, 0))])!.meter, 350);
});

test('Gleiche Kante: Umweg über andere Wege kann kürzer sein', () => {
  const g = graph([['x', 'y', [P(0, 0), P(0, 100), P(5, 100), P(5, 0)]], ['x', 'y', [P(0, 0), P(5, 0)]]]);
  const r = finde(g, [{ ...auf(g, P(0, 10)) }], [{ ...auf(g, P(5, 10)) }])!;
  nah(r.meter, 25);
});

test('Gesperrte Kanten, keine Route, Treppen', () => {
  const g = quadrat({ gesperrt: true });
  nah(auf(g, P(10, 1)).abstand, 10, 0.1);
  nah(finde(g, [auf(g, P(0, 10))], [auf(g, P(100, 10))])!.meter, 280);
  const zwei = graph([['a', 'b', [a, b]], ['c', 'd', [c, d]]]);
  assert.equal(finde(zwei, [auf(zwei, a)], [auf(zwei, c)]), null);
  assert.equal(finde(zwei, [], [auf(zwei, c)]), null);
  const t = quadrat({ treppe: true });
  const [s, z] = [aufKante(t, P(0, 10), { max: 5 })!, aufKante(t, P(100, 10), { max: 5 })!];
  const mit = finde(t, [s], [z])!, ohne = finde(t, [s], [z], { rollen: true })!;
  nah(mit.meter, 120); assert.equal(mit.treppen, 1);
  nah(ohne.meter, 280); assert.equal(ohne.treppen, 0);
});

test('Rollstuhl: rauer Weg nur ohne vernünftigen Umweg, Hängebrücke nie, Meter bleiben echt', () => {
  const lauf = (belag: 'rau' | 'ungeeignet', von: number) => {
    const g = quadrat({ belag });
    const [s, z] = [aufKante(g, P(0, von), { max: 5 })!, aufKante(g, P(100, von), { max: 5 })!];
    return finde(g, [s], [z], { rollen: true })!;
  };
  nah(lauf('rau', 10).meter, 280); // Umweg 280 statt 20 + 4 x 100
  assert.equal(lauf('rau', 10).rau, 0);
  nah(lauf('ungeeignet', 10).meter, 280);
});

test('Mehrere Starts und Ziele: das günstigste Paar gewinnt', () => {
  const g = quadrat();
  const r = finde(g, [auf(g, P(0, 90)), auf(g, P(40, 0))], [auf(g, P(100, 80)), auf(g, P(70, 0))])!;
  nah(r.meter, 30);
  assert.deepEqual([r.start, r.ziel], [1, 1]);
});

test('GPS zieht im Zweifel den Weg im Freien vor', () => {
  const g = graph([['t', 'u', [P(0, 0), P(100, 0)], { innen: true }], ['v', 'w', [P(0, 6), P(100, 6)]]]);
  assert.equal(aufKante(g, P(50, 1), { max: 30 })!.kante.von, 't');
  assert.equal(aufKante(g, P(50, 1), { max: 30, innenAufschlag: 10 })!.kante.von, 'v');
});

test('Gehzeit', () => {
  assert.equal(gehminuten(400, 4), 6);
  assert.equal(gehminuten(401, 4), 7);
  assert.equal(gehminuten(0, 4), 1);
});

test('Echte Daten: Dijkstra stimmt mit Floyd-Warshall überein', async () => {
  const g = JSON.parse(await readFile(new URL('../data/graph.json', import.meta.url), 'utf8')) as Graph;
  const ids = Object.keys(g.knoten), nr = new Map(ids.map((k, i) => [k, i])), n = ids.length;
  const m = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) m[i * n + i] = 0;
  for (const k of g.kanten) if (!k.gesperrt) {
    const [x, y] = [nr.get(k.von)!, nr.get(k.nach)!];
    if (k.einbahn !== -1) m[x * n + y] = Math.min(m[x * n + y], k.laenge);
    if (k.einbahn !== 1) m[y * n + x] = Math.min(m[y * n + x], k.laenge);
  }
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = m[i * n + k] + m[k * n + j];
    if (x < m[i * n + j]) m[i * n + j] = x;
  }
  const offen = g.kanten.filter((k) => !k.gesperrt);
  let geprueft = 0;
  for (let i = 0; i < 300; i++) {
    const [s, z] = [offen[(i * 37) % offen.length], offen[(i * 101 + 13) % offen.length]];
    if (s === z) continue;
    const lage = (kante: Kante, teil: number): Lage => ({ kante, m: kante.laenge * teil, punkt: kante.geometrie[0], abstand: 0 });
    const [ls, lz] = [lage(s, 0.3), lage(z, 0.6)];
    let soll = Infinity;
    for (const [x, dx] of [[s.nach, s.einbahn !== -1 ? 0.7 : Infinity], [s.von, s.einbahn !== 1 ? 0.3 : Infinity]] as const)
      for (const [y, dy] of [[z.von, z.einbahn !== -1 ? 0.6 : Infinity], [z.nach, z.einbahn !== 1 ? 0.4 : Infinity]] as const)
        soll = Math.min(soll, dx * s.laenge + m[nr.get(x)! * n + nr.get(y)!] + dy * z.laenge);
    const r = finde(g, [ls], [lz]);
    if (soll === Infinity) assert.equal(r, null);
    else { nah(r!.meter, soll, 0.01); nah(laenge(r!.geometrie), soll, 0.6); geprueft++; }
  }
  assert.ok(geprueft > 250);
});
