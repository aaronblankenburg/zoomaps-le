import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine } from '../src/lib/geo.ts';
import { aufKante, finde, wegeAb } from '../src/lib/route.ts';
import { sichtfrei } from '../src/lib/platz.ts';
import { attribute, baueGraph, begehbar, querverbindungen } from '../scripts/lib/graph.mjs';

const P = (x, y) => [12.37 + x / 69450, 51.35 + y / 111195]; // etwa Meter
function weg(ref, punkte, tags = { highway: 'footway' }, klasse = 'besucher') {
  const teile = [];
  for (let i = 1; i < punkte.length; i++) {
    const [[a, pa], [b, pb]] = [punkte[i - 1], punkte[i]];
    teile.push({ a, b, pa, pb, m: haversine(pa, pb) });
  }
  return { ref, tags, klasse, flaeche: tags.area === 'yes', teile };
}
const A = [1, P(0, 0)], B = [2, P(50, 0)], C = [3, P(100, 0)], D = [4, P(50, 50)], X = [5, P(25, 0)];
const netz = () => [weg('way/1', [A, X, B, C]), weg('way/2', [B, D])];
const bau = (wege, features = [], mehr = {}) => baueGraph(wege, { eingang: 1, korrekturen: { features }, ...mehr });
const linie = (coordinates, properties) => ({ type: 'Feature', properties: { hinweis: 'Test', ...properties }, geometry: { type: 'LineString', coordinates } });
const summe = (g) => g.kanten.reduce((x, k) => x + k.laenge, 0);

test('Knoten nur an Kreuzungen und Enden, volle Geometrie bleibt', () => {
  const g = bau(netz());
  assert.deepEqual(Object.keys(g.knoten).sort(), ['1', '2', '3', '4']);
  assert.equal(g.kanten.length, 3);
  assert.equal(g.kanten[0].geometrie.length, 3);
  assert.ok(Math.abs(summe(g) - 150) < 0.5);
});

test('Attribute aus Tags', () => {
  const a = (tags, klasse) => attribute(weg('w', [A, B], tags, klasse));
  assert.equal(a({ highway: 'steps' }).treppe, true);
  assert.equal(a({ highway: 'footway', oneway: 'yes' }).einbahn, 1);
  assert.equal(a({ highway: 'footway', oneway: '-1' }).einbahn, -1);
  assert.equal(a({ highway: 'footway', oneway: 'yes', 'oneway:foot': 'no' }).einbahn, 0);
  assert.equal(a({ highway: 'service' }, 'zweifel').gesperrt, true);
  assert.equal(attribute(weg('w', [A, B]), { notausgaenge: new Set([2]) }).grund, 'Notausgang');
});

test('Betriebswege fehlen, Inseln werden verworfen, Wege hinter Sperren sind gesperrt', () => {
  const g = bau([...netz(), weg('way/3', [C, [6, P(150, 0)]], undefined, 'gesperrt'), weg('way/4', [[7, P(0, 90)], [8, P(9, 90)]]),
    weg('way/5', [D, [9, P(50, 80)]], undefined, 'zweifel'), weg('way/6', [[9, P(50, 80)], [10, P(80, 80)]])]);
  assert.ok(!g.kanten.some((k) => k.id.startsWith('way/3')));
  assert.deepEqual(g.verworfen.map((k) => k.id), ['way/4#0']);
  assert.equal(g.kanten.find((k) => k.id === 'way/6#0').grund, 'nur über gesperrte Wege erreichbar');
});

test('Einbahn und Sperrung bei Erreichbarkeit', () => {
  const g = bau([weg('way/1', [A, B], { highway: 'footway', oneway: 'yes' }), weg('way/2', [B, C], undefined, 'zweifel')]);
  assert.deepEqual([...begehbar(g, 1)], ['1', '2']);
  assert.deepEqual([...begehbar(g, 2)], ['2']);
  assert.deepEqual([...begehbar(g, 1, { rueckwaerts: true })], ['1']);
});

test('Korrektur sperrt nur das gezeichnete Stück', () => {
  const g = bau(netz(), [linie([P(50, 0), P(100, 0)], { aktion: 'aendern', gesperrt: true })]);
  assert.deepEqual(g.kanten.filter((k) => k.gesperrt).map((k) => [k.von, k.nach, k.grund]), [['2', '3', 'Test']]);
});

test('Korrektur überlebt, wenn OSM den Weg teilt und umnummeriert', () => {
  const k = [linie([P(0, 0), P(100, 0)], { aktion: 'aendern', gesperrt: true, osm: 'way/1' })];
  const neu = [weg('way/901', [A, X]), weg('way/902', [C, B, X]), weg('way/2', [B, D])];
  const g = bau(neu, k);
  assert.deepEqual(g.kanten.filter((x) => x.grund === 'Test').map((x) => x.id.split('#')[0]).sort(), ['way/901', 'way/902', 'way/902']);
});

test('Korrektur: Einbahn folgt der gezeichneten Richtung', () => {
  const k = [linie([P(100, 0), P(50, 0)], { aktion: 'aendern', einbahn: 1 })];
  assert.equal(bau(netz(), k).kanten.find((x) => x.nach === '3').einbahn, -1);
});

test('Korrektur gibt einen Zweifelsfall frei', () => {
  const w = [...netz(), weg('way/5', [D, C], undefined, 'zweifel')];
  const g = bau(w, [linie([P(50, 50), P(100, 0)], { aktion: 'aendern', gesperrt: false })]);
  const k = g.kanten.find((x) => x.id === 'way/5#0');
  assert.equal(k.gesperrt, false);
  assert.equal(k.grund, undefined);
});

test('Neuer Weg teilt die getroffene Kante', () => {
  const g = bau(netz(), [linie([P(75, 1), P(75, 30)], { aktion: 'neu', treppe: true })]);
  const neu = g.kanten.find((k) => k.id === 'korrektur/1#0');
  assert.equal(neu.treppe, true);
  assert.equal(g.kanten.filter((k) => k.von === neu.von || k.nach === neu.von).length, 3);
  assert.ok(Math.abs(summe(g) - 180) < 1.5);
});

test('Fehlerhafte Korrekturen brechen laut ab', () => {
  assert.throws(() => bau(netz(), [linie([P(0, 40), P(9, 40)], { aktion: 'aendern', gesperrt: true })]), /trifft keinen Weg/);
  assert.throws(() => bau(netz(), [linie([P(0, 40), P(9, 40)], { aktion: 'neu' })]), /kein Ende/);
  assert.throws(() => bau(netz(), [linie([P(0, 0), P(50, 0)], { aktion: 'aendern', gesperrt: 'ja' })]), /ungültiger Wert/);
});

test('Weg schneidet Platzrand ohne gemeinsamen Punkt', () => {
  const platz = weg('way/9', [[11, P(0, 0)], [12, P(40, 0)], [13, P(40, 40)], [14, P(0, 40)], [11, P(0, 0)]], { highway: 'footway', area: 'yes' });
  const quer = weg('way/8', [[1, P(-20, 10)], [2, P(20, 10)]]), ab = weg('way/7', [[13, P(40, 40)], [15, P(60, 60)]]);
  const g = bau([platz, quer, ab]), RAND = 'way/9/rand-way/8-0';
  assert.ok(Object.keys(g.knoten).includes(RAND));
  assert.ok(g.kanten.some((k) => k.id.includes('/quer') && [k.von, k.nach].sort().join() === ['13', RAND].sort().join()));
  const bruecke = { ...quer, tags: { highway: 'footway', layer: '1' } };
  assert.ok(!Object.keys(bau([platz, bruecke, ab]).knoten).some((k) => k.includes('rand')));
});

test('Mitten auf dem Platz und am Rand geht es geradeaus zu jeder sichtbaren Ecke', () => {
  // L-förmiger Platz: Bei (10, 10) springt eine Ecke ein.
  const ecken = [P(0, 0), P(40, 0), P(40, 10), P(10, 10), P(10, 40), P(0, 40), P(0, 0)];
  const platz = weg('way/9', ecken.map((p, i) => [i % 6 + 1, p]), { highway: 'footway', area: 'yes' });
  const g = bau([platz, weg('way/10', [[1, P(0, 0)], [21, P(-20, 0)]])]);
  const lang = (a, b) => { const [x, y] = [a, b].map((p) => aufKante(g, p, { max: 30 })), r = finde(g, [x], [y]); assert.ok(Math.abs(r.meter - wegeAb(g, x)(y).meter) < 0.01); return r; };
  const nah = (x, y) => assert.ok(Math.abs(x - y) < 0.2, `${x} statt ${y}`);
  nah(lang(P(5, 5), P(30, 3)).meter, Math.hypot(25, 2));
  // Um die einspringende Ecke herum, nicht über sie hinweg.
  const r = lang(P(30, 5), P(5, 30));
  nah(r.meter, 2 * Math.hypot(20, 5));
  assert.ok(r.geometrie.some((p) => haversine(p, P(10, 10)) < 0.1));
  // Vom Rand zum Rand, beide neben keiner Ecke.
  nah(lang(P(25, 0), P(0, 20)).meter, Math.hypot(15, 10) + Math.hypot(10, 10));
});

test('Platz: diagonal statt am Rand, aber nicht durch ein Hindernis', () => {
  const ring = [[1, P(0, 0)], [2, P(40, 0)], [3, P(40, 40)], [4, P(0, 40)], [1, P(0, 0)]].map(([id, c]) => ({ id, c }));
  assert.deepEqual(querverbindungen(ring, [1, 3]).map((k) => k.sort()), [[1, 3]]);
  const haus = [P(15, 15), P(25, 15), P(25, 25), P(15, 25), P(15, 15)];
  assert.deepEqual(querverbindungen(ring, [1, 3], [haus]), []);
  const winkel = [[1, P(0, 0)], [2, P(40, 0)], [3, P(40, 10)], [4, P(10, 10)], [5, P(10, 40)], [6, P(0, 40)], [1, P(0, 0)]].map(([id, c]) => ({ id, c }));
  assert.ok(querverbindungen(winkel, [3, 5]).every(([a, b]) => ![a, b].includes(3) || ![a, b].includes(5)));
});

test('Querkanten schneiden keine einspringende Ecke, dürfen sie aber streifen', () => {
  const ring = [P(0, 0), P(40, 0), P(40, 40), P(21, 40), P(20, 20), P(19, 40), P(0, 40), P(0, 0)], frei = (a, b) => sichtfrei(a, b, { ring, hindernisse: [] });
  assert.ok(frei(P(0, 10), P(40, 10)));
  assert.ok(frei(P(0, 20), P(40, 20)));
  assert.ok(!frei(P(0, 23), P(40, 23)));
  assert.ok(!frei(P(0, 39), P(40, 39)));
  assert.ok(frei(P(0, 0), P(40, 0)));
  assert.ok(!sichtfrei(P(0, 10), P(40, 10), { ring, hindernisse: [[P(19, 9), P(21, 9), P(21, 11), P(19, 11), P(19, 9)]] }));
});
