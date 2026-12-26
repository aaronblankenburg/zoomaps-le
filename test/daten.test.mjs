import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { haversine, imRing } from '../src/lib/geo.ts';
import { aufKante, finde } from '../src/lib/route.ts';
import { GONDWANALAND, begehbar, naechsteKante } from '../scripts/lib/graph.mjs';
import { ladeOsm, punkt } from '../scripts/lib/osm.mjs';
import { slug } from '../scripts/lib/slug.mjs';
import { imZoo } from '../scripts/lib/tiere.mjs';
import { ARTEN, ZEICHEN } from '../src/welten.ts';

const lies = async (p) => JSON.parse(await readFile(new URL(`../data/${p}`, import.meta.url), 'utf8'));
const graph = await lies('graph.json');
const { tiere } = await lies('tiere.json');
const { einrichtungen } = await lies('einrichtungen.json');
const alle = [...tiere, ...einrichtungen];
const { eingang, ausgang } = graph.meta;

test('Kanten: Länge > 0, passt zur Geometrie, Knoten vorhanden, IDs eindeutig', () => {
  assert.equal(new Set(graph.kanten.map((k) => k.id)).size, graph.kanten.length);
  for (const k of graph.kanten) {
    assert.ok(k.laenge > 0, k.id);
    const m = k.geometrie.reduce((x, p, i) => (i ? x + haversine(k.geometrie[i - 1], p) : 0), 0);
    assert.ok(Math.abs(m - k.laenge) < 0.02, k.id);
    assert.deepEqual(graph.knoten[k.von], k.geometrie[0]);
    assert.deepEqual(graph.knoten[k.nach], k.geometrie.at(-1));
    assert.equal(k.gesperrt, 'grund' in k, k.id);
  }
});

test('Tiere: Felder, eindeutige IDs, gültige Ziele', () => {
  const ids = new Set(tiere.map((t) => t.id));
  assert.equal(ids.size, tiere.length);
  for (const t of tiere) {
    assert.ok(['aktiv', 'winter', 'umbau', 'ohne_standort'].includes(t.status), t.id);
    assert.ok(t.name && t.bereich && typeof t.hinweis === 'string', t.id);
    assert.equal(t.sichtpunkte.length === 0, t.status === 'ohne_standort', t.id);
    for (const s of [...t.sichtpunkte, ...t.orte ?? []]) assert.equal(typeof s.geprueft, 'boolean', t.id);
  }
});

test('Jedes Tier hat einen Platz auf der Karte, eigene Orte liegen im Zoo', async () => {
  const { flaechen, punkte, grenze } = await lies('karte.json');
  const da = new Set([...flaechen.features, ...punkte.features].flatMap((f) => f.properties.tiere ?? []));
  assert.deepEqual(tiere.filter((t) => !da.has(t.id)).map((t) => t.id), []);
  for (const t of tiere) for (const o of t.orte ?? []) assert.ok(imZoo([o.lon, o.lat], grenze), t.id);
});

test('Einrichtungen: alle aus dem Zooplan da, mit bekannter Art, Ort im Zoo und Ziel', async () => {
  const [{ einrichtungen: plan }, { grenze }] = await Promise.all(['zooplan-abgleich.json', 'karte.json'].map(lies));
  assert.deepEqual(plan.map((e) => slug(e.name)).filter((id) => !einrichtungen.some((e) => e.id === id)), []);
  assert.equal(new Set(alle.map((t) => t.id)).size, alle.length);
  for (const e of einrichtungen) {
    assert.ok(e.name && ARTEN[e.art] && typeof e.hinweis === 'string', e.id);
    assert.ok(e.orte.length && e.orte.every((o) => imZoo([o.lon, o.lat], grenze) && typeof o.geprueft === 'boolean'), e.id);
    assert.ok(e.sichtpunkte.length, e.id);
  }
});

test('Jeder Sichtpunkt: höchstens 30 m vom Weg, hin und zurück erreichbar', () => {
  const hin = begehbar(graph, eingang), zumAusgang = begehbar(graph, ausgang, { rueckwaerts: true });
  assert.ok(hin.has(ausgang));
  for (const t of alle) for (const s of t.sichtpunkte) {
    const { abstand, kante } = naechsteKante(graph, [s.lon, s.lat]);
    assert.ok(abstand <= 30, `${t.id}: ${abstand.toFixed(0)} m`);
    assert.ok(hin.has(kante.von) && hin.has(kante.nach), `${t.id}: nicht erreichbar`);
    assert.ok(zumAusgang.has(kante.nach) || zumAusgang.has(kante.von), `${t.id}: kein Weg zum Ausgang`);
  }
});

const inHalle = (t) => t.hinweis.includes('In der Halle Gondwanaland.');

test('Orte in Gondwanaland haben ihr Ziel in der Halle, alle anderen draußen', async () => {
  const osm = await ladeOsm();
  const halle = osm.way.get(GONDWANALAND).nodes.map((n) => punkt(osm, n));
  // Von Hand gesetzte Punkte dürfen abweichen.
  for (const t of alle) for (const s of t.sichtpunkte) if (!s.hand) assert.equal(imRing([s.lon, s.lat], halle), inHalle(t), t.id);
});

test('In Gondwanaland navigieren: vom Haupteingang hin, untereinander und zum Ausgang', () => {
  const lage = (p) => aufKante(graph, p, { max: 30 });
  const innen = alle.filter(inHalle).map((t) => [t.id, t.sichtpunkte.map((s) => lage([s.lon, s.lat]))]);
  assert.ok(innen.length > 25);
  const [ein, aus] = [eingang, ausgang].map((k) => [lage(graph.knoten[k])]);
  for (const [id, l] of innen) {
    assert.ok(finde(graph, ein, l), `Eingang → ${id}`);
    assert.ok(finde(graph, l, aus), `${id} → Ausgang`);
    for (const [id2, l2] of innen) assert.ok(finde(graph, l, l2), `${id} → ${id2}`);
  }
});

test('Jedes Tier hat ein Emoji oder ein eigenes Bild, kein Bild ist überzählig', async () => {
  const bilder = (await readdir(new URL('../src/tierbilder', import.meta.url))).map((d) => d.replace('.svg', ''));
  assert.deepEqual(tiere.filter((t) => !ZEICHEN[t.id] && !bilder.includes(t.id)).map((t) => t.id), []);
  assert.deepEqual(bilder.filter((id) => !tiere.some((t) => t.id === id)), []);
});
