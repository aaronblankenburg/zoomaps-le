#!/usr/bin/env node
// Ergänzt data/tiere.json um fehlende Tiere und Vorschläge für Sichtpunkte.
// Von Hand gepflegte Einträge bleiben unangetastet. Mit --neu werden ausschließlich
// Tiere neu berechnet, bei denen noch nichts geprüft oder von Hand verschoben ist.
import { readFile } from 'node:fs/promises';
import { naechsteKante } from './lib/graph.mjs';
import { haversine, imRing, projiziere, schnitt } from '../src/lib/geo.ts';
import { ladeOsm, punkt, ringe } from './lib/osm.mjs';
import { slug } from './lib/slug.mjs';
import { EINRICHTUNGEN, HALLENPLATZ, NACHBAR, TIERE, schreibe, wegfinder } from './lib/tiere.mjs';

const NEU = process.argv.includes('--neu');
const NAH_M = 8, ABSTAND_M = 30, HOECHSTENS = 4, SCHRITT_M = 2;
const lies = async (u) => JSON.parse(await readFile(u, 'utf8'));
const osm = await ladeOsm();
const graph = await lies(new URL('../data/graph.json', import.meta.url));
const { tiere: plan, einrichtungen: planEinrichtungen } = await lies(new URL('../data/zooplan-abgleich.json', import.meta.url));
const alt = await lies(TIERE).catch((e) => { if (e.code === 'ENOENT') return { tiere: [] }; throw e; });

const { nutzbar, naechster } = wegfinder(osm, graph);
// Kandidaten: alle 2 m auf nutzbaren Wegen
const kandidaten = [];
for (const k of graph.kanten.filter(nutzbar)) for (let i = 1; i < k.geometrie.length; i++) {
  const [a, b] = [k.geometrie[i - 1], k.geometrie[i]];
  const n = Math.max(1, Math.ceil(haversine(a, b) / SCHRITT_M));
  for (let j = 0; j <= n; j++) kandidaten.push([a[0] + (j / n) * (b[0] - a[0]), a[1] + (j / n) * (b[1] - a[1])]);
}
const gebaeude = [...osm.way.values()].filter((w) => w.tags.building && w.tags.building !== 'roof')
  .map((w) => ({ id: `way/${w.id}`, c: w.nodes.map((n) => punkt(osm, n)) }));

const umrisse = (ref) => {
  const [typ, id] = ref.split('/');
  if (typ === 'node') return [];
  const o = osm[typ].get(+id);
  return (typ === 'way' ? [o.nodes] : ringe(osm, o)).map((r) => r.map((n) => punkt(osm, n)));
};
function randpunkt(p, ring) {
  let b = { abstand: Infinity };
  for (let i = 1; i < ring.length; i++) { const pr = projiziere(p, ring[i - 1], ring[i]); if (pr.abstand < b.abstand) b = pr; }
  return b;
}
const verdeckt = (p, q, ref) => gebaeude.some((g) => g.id !== ref && g.c.some((x, i) => i && schnitt(p, q, g.c[i - 1], x) !== null));

function vorschlaege(t) {
  const punkte = [];
  const nimm = (p) => { if (punkte.length < HOECHSTENS && punkte.every((q) => haversine(p, q) >= (punkte.fest ? ABSTAND_M : 5))) punkte.push(p); };
  for (const ref of t.blick ?? []) {
    const b = naechsteKante(graph, punkt(osm, +ref.split('/')[1]), nutzbar);
    if (b.abstand <= 30) nimm(b.punkt);
  }
  punkte.fest = true;
  const auto = [];
  for (const ref of t.osm) {
    const [typ, id] = ref.split('/');
    const o = osm[typ].get(+id);
    if (o.tags.building && t.blick) continue;
    if (typ === 'node') { if (!t.blick) auto.push(...[naechster(punkt(osm, +id))].filter((b) => b.abstand <= 30).map((b) => ({ p: b.punkt, d: b.abstand }))); continue; }
    for (const ring of umrisse(ref)) for (const p of kandidaten) {
      const r = randpunkt(p, ring);
      const d = imRing(p, ring) ? 0 : r.abstand;
      if (d <= 30) auto.push({ p, d, ziel: r.punkt, ref });
    }
  }
  if (!auto.length) return punkte;
  // Erst der nächste Punkt, dann weitere gute Stellen mit Abstand zueinander.
  // Aufsteigend geprüft, damit die teure Verdeckung nur für infrage kommende Punkte anfällt.
  auto.sort((x, y) => Math.max(x.d, 2) - Math.max(y.d, 2));
  let grenze = null;
  for (const { p, d, ziel, ref } of auto) {
    if (punkte.length >= HOECHSTENS || (grenze !== null && d > grenze)) break;
    if (punkte.some((q) => haversine(p, q) < ABSTAND_M) && grenze !== null) continue;
    if (d && ziel && verdeckt(p, ziel, ref)) continue;
    grenze ??= Math.max(NAH_M, d + 1);
    nimm(p);
  }
  return punkte;
}

const sp = (p) => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), geprueft: false });
const WINTER = 'Im Winter eventuell nur eingeschränkt zu sehen.';
const UMBAU = 'Anlage wird laut Zooplan noch umgestaltet.';

const soll = [{ id: 'gondwanaland', name: 'Gondwanaland', bereich: 'Gondwanaland', status: 'aktiv', hinweis: 'Ziel ist der Eingang der Halle.', blick: ['node/2994806357'], osm: [] }];
for (const t of plan) {
  const inHalle = t.bereich === 'Gondwanaland';
  const ohne = !inHalle && t.treffer === 'fehlt' && !t.lage;
  soll.push({
    id: slug(t.name), name: t.name, bereich: t.bereich,
    status: ohne ? 'ohne_standort' : t.status ?? 'aktiv',
    hinweis: [inHalle && 'In der Halle Gondwanaland.', t.halle && HALLENPLATZ, ohne && 'Standort noch nicht aufgenommen.', t.lage === 'nachbar' && NACHBAR, t.status === 'winter' && WINTER, t.status === 'umbau' && UMBAU].filter(Boolean).join(' '),
    ...(inHalle && { ziel: 'gondwanaland' }), ...(t.halle && { orte: [sp(punkt(osm, +t.halle.split('/')[1]))] }), blick: t.blick, osm: inHalle ? [] : t.osm,
  });
}
const ergebnis = [...alt.tiere];
let neu = 0;
for (const { blick, osm: refs, ...t } of soll) {
  const i = ergebnis.findIndex((x) => x.id === t.id);
  // Einträge ohne Standort werden nachgetragen, sobald der Abgleich einen hergibt.
  const nachtrag = i >= 0 && ergebnis[i].status === 'ohne_standort' && !ergebnis[i].sichtpunkte.length && t.status !== 'ohne_standort';
  // Plätze in der Halle ebenso: nur ergänzen, nie überschreiben.
  if (i >= 0 && t.orte && !ergebnis[i].orte) {
    const { sichtpunkte, ...rest } = ergebnis[i];
    ergebnis[i] = { ...rest, hinweis: t.hinweis, orte: t.orte, sichtpunkte };
    neu++;
    continue;
  }
  const fest = i >= 0 && [...ergebnis[i].sichtpunkte, ...ergebnis[i].orte ?? []].some((s) => s.geprueft || s.hand);
  if (i >= 0 && !nachtrag && !(NEU && !fest)) continue;
  const punkte = t.ziel ? [] : vorschlaege({ blick, osm: refs }).map(sp);
  if (i >= 0) ergebnis[i] = { ...ergebnis[i], ...(nachtrag && { status: t.status, hinweis: t.hinweis }), sichtpunkte: punkte };
  else ergebnis.push({ ...t, sichtpunkte: punkte });
  neu++;
}
await schreibe(TIERE, ergebnis);

// Gastronomie, Toiletten, Service und Attraktionen: fehlende ergänzen, vorhandene nie ändern.
const { einrichtungen } = await lies(EINRICHTUNGEN).catch((e) => { if (e.code === 'ENOENT') return { einrichtungen: [] }; throw e; });
const vorher = einrichtungen.length;
for (const e of planEinrichtungen) {
  const id = slug(e.name);
  if (einrichtungen.some((x) => x.id === id)) continue;
  const [typ, nr] = e.osm.split('/');
  const o = osm[typ].get(+nr);
  const ring = typ === 'node' ? [[o.lon, o.lat]] : o.nodes.map((n) => punkt(osm, n));
  const [ost, nord] = e.versatz ?? [0, 0];
  const [lon, lat] = [0, 1].map((k) => { const w = ring.map((p) => p[k]); return (Math.min(...w) + Math.max(...w)) / 2; });
  const p = [lon + ost / 69500, lat + nord / 111250];
  einrichtungen.push({
    id, name: e.name, art: e.art,
    hinweis: [e.halle && 'In der Halle Gondwanaland.', e.lage === 'nachbar' && (e.halle ? HALLENPLATZ : NACHBAR), e.text].filter(Boolean).join(' '),
    ...(e.halle && { ziel: 'gondwanaland' }), orte: [sp(p)], sichtpunkte: e.halle ? [] : [sp(naechster(p).punkt)],
  });
}
await schreibe(EINRICHTUNGEN, einrichtungen);
console.log(`${einrichtungen.length} Einrichtungen, ${einrichtungen.length - vorher} neu`);

console.log(`${ergebnis.length} Tiere, ${neu} neu berechnet, ${ergebnis.reduce((x, t) => x + t.sichtpunkte.length, 0)} Sichtpunkte`);
for (const t of ergebnis) console.log(`  ${t.id}: ${t.ziel ? '→ ' + t.ziel : t.sichtpunkte.length} ${t.status}`);
