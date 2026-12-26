#!/usr/bin/env node
// Ergänzt data/tiere.json um fehlende Tiere und Vorschläge für Sichtpunkte.
// Von Hand gepflegte Einträge bleiben unangetastet. Mit --neu werden ausschließlich
// Tiere neu berechnet, bei denen noch kein einziger Sichtpunkt geprüft ist.
import { readFile, writeFile } from 'node:fs/promises';
import { GONDWANALAND, EINGANG, begehbar, naechsteKante } from './lib/graph.mjs';
import { haversine, imRing, projiziere, schnitt } from '../src/lib/geo.ts';
import { ladeOsm, punkt, ringe } from './lib/osm.mjs';
import { slug } from './lib/slug.mjs';

const NEU = process.argv.includes('--neu');
const NAH_M = 8, ABSTAND_M = 30, HOECHSTENS = 4, SCHRITT_M = 2;
const datei = new URL('../data/tiere.json', import.meta.url);
const lies = async (u) => JSON.parse(await readFile(u, 'utf8'));
const osm = await ladeOsm();
const graph = await lies(new URL('../data/graph.json', import.meta.url));
const { tiere: plan } = await lies(new URL('../data/zooplan-abgleich.json', import.meta.url));
const alt = await lies(datei).catch((e) => { if (e.code === 'ENOENT') return { tiere: [] }; throw e; });

const halle = osm.way.get(GONDWANALAND).nodes.map((n) => punkt(osm, n));
const da = begehbar(graph, EINGANG);
// Kandidaten: alle 2 m auf offenen, vom Eingang erreichbaren Wegen außerhalb von Gondwanaland
const nutzbar = (k) => !k.gesperrt && da.has(k.von) && da.has(k.nach) && !k.geometrie.some((p) => imRing(p, halle));
// Ohne Treppen erreichbare Wege gehen vor: ein Weg oben auf einem Bauwerk liegt sonst scheinbar am nächsten.
const eben = begehbar({ kanten: graph.kanten.filter((k) => !k.treppe) }, EINGANG);
const naechster = (p) => {
  const b = naechsteKante(graph, p, (k) => nutzbar(k) && !k.treppe && eben.has(k.von) && eben.has(k.nach));
  return b.abstand <= 30 ? b : naechsteKante(graph, p, nutzbar);
};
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
    hinweis: [inHalle && 'In der Halle Gondwanaland.', ohne && 'Standort noch nicht aufgenommen.', t.lage === 'nachbar' && 'Standort nur ungefähr, aus der Nachbarschaft im Zooplan abgeleitet.', t.status === 'winter' && WINTER, t.status === 'umbau' && UMBAU].filter(Boolean).join(' '),
    ...(inHalle && { ziel: 'gondwanaland' }), blick: t.blick, osm: inHalle ? [] : t.osm,
  });
}
const ergebnis = [...alt.tiere];
let neu = 0;
for (const { blick, osm: refs, ...t } of soll) {
  const i = ergebnis.findIndex((x) => x.id === t.id);
  // Einträge ohne Standort werden nachgetragen, sobald der Abgleich einen hergibt.
  const nachtrag = i >= 0 && ergebnis[i].status === 'ohne_standort' && !ergebnis[i].sichtpunkte.length && t.status !== 'ohne_standort';
  if (i >= 0 && !nachtrag && !(NEU && !ergebnis[i].sichtpunkte.some((s) => s.geprueft))) continue;
  const punkte = t.ziel ? [] : vorschlaege({ blick, osm: refs }).map(sp);
  if (i >= 0) ergebnis[i] = { ...ergebnis[i], ...(nachtrag && { status: t.status, hinweis: t.hinweis }), sichtpunkte: punkte };
  else ergebnis.push({ ...t, sichtpunkte: punkte });
  neu++;
}
const zeile = (t) => {
  const { sichtpunkte, ...rest } = t;
  const kopf = Object.entries(rest).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},\n`).join('');
  const liste = sichtpunkte.length ? `[\n${sichtpunkte.map((s) => `   ${JSON.stringify(s)}`).join(',\n')}\n  ]` : '[]';
  return ` {\n${kopf}  "sichtpunkte": ${liste}\n }`;
};
await writeFile(datei, `{\n"tiere": [\n${ergebnis.map(zeile).join(',\n')}\n]\n}\n`);
console.log(`${ergebnis.length} Tiere, ${neu} neu berechnet, ${ergebnis.reduce((x, t) => x + t.sichtpunkte.length, 0)} Sichtpunkte`);
for (const t of ergebnis) console.log(`  ${t.id}: ${t.ziel ? '→ ' + t.ziel : t.sichtpunkte.length} ${t.status}`);
