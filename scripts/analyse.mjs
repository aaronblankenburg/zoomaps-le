#!/usr/bin/env node
// Phase 1: wertet die abgelegten OSM-Rohdaten aus (ohne Netz) und schreibt
//   data/REPORT.md, data/osm/zoo.geojson und vorschau/index.html
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { haversine, imRing, projiziere, schneideZu, schnitt, zuMeter } from './lib/geo.mjs';
import { einstufung, ladeOsm, punkt, ringe } from './lib/osm.mjs';

const wurzel = new URL('../', import.meta.url);
const osm = await ladeOsm();
const abgleich = JSON.parse(await readFile(new URL('data/zooplan-abgleich.json', wurzel), 'utf8'));
const EINGANG = 2419480991; // entrance=main am Haupteingang
const LUECKE_M = 5;
const UMWEG_M = 25; // unter 5 m Luftlinie, aber mehr als das zu laufen = verdächtig

const zoo = [...osm.relation.values()].find((r) => r.tags.tourism === 'zoo');
const [grenze] = ringe(osm, zoo).map((r) => r.map((n) => punkt(osm, n)));

// ---------- Wege zuschneiden ----------
// Teilstück = { way, a, b, pa, pb, m }. Am Rand entstehen Schnittknoten "way:index:t".
// Plätze können auch Multipolygone sein; ihr Außenumriss wirkt wie ein Way mit area=yes.
const quellen = [...osm.way.values()].filter((w) => w.tags.highway).map((w) => ({ ...w, ref: `way/${w.id}` }));
for (const r of osm.relation.values()) {
  if (!r.tags.highway || r.tags.type !== 'multipolygon') continue;
  for (const nodes of ringe(osm, r)) quellen.push({ id: r.id, ref: `relation/${r.id}`, nodes, tags: { ...r.tags, area: 'yes' } });
}
const wege = [];
for (const way of quellen) {
  const teile = [];
  for (let i = 1; i < way.nodes.length; i++) {
    const [a, b] = [way.nodes[i - 1], way.nodes[i]];
    const [pa, pb] = [punkt(osm, a), punkt(osm, b)];
    for (const [t0, t1] of schneideZu(pa, pb, grenze)) {
      const auf = (t) => [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1])];
      const s = {
        a: t0 === 0 ? a : `${way.id}:${i}:${t0.toFixed(4)}`, b: t1 === 1 ? b : `${way.id}:${i}:${t1.toFixed(4)}`,
        pa: auf(t0), pb: auf(t1),
      };
      s.m = haversine(s.pa, s.pb);
      if (s.m > 0.01) teile.push(s);
    }
  }
  if (!teile.length) continue;
  const w = {
    id: way.id, ref: way.ref, tags: way.tags, teile, klasse: einstufung(way.tags),
    flaeche: way.tags.area === 'yes', m: teile.reduce((x, s) => x + s.m, 0),
    geschnitten: teile.some((s) => typeof s.a === 'string' || typeof s.b === 'string') || teile.length < way.nodes.length - 1,
  };
  for (const s of teile) s.way = w;
  wege.push(w);
}
const linien = wege.filter((w) => !w.flaeche);

// ---------- Graph-Hilfen ----------
function baueGraph(ws, { einbahn = false, rueckwaerts = false } = {}) {
  const g = new Map();
  const kante = (a, b, m) => { if (!g.has(a)) g.set(a, []); g.get(a).push([b, m]); };
  for (const w of ws) for (const s of w.teile) {
    if (!g.has(s.a)) g.set(s.a, []);
    if (!g.has(s.b)) g.set(s.b, []);
    const nurVor = einbahn && w.tags.oneway === 'yes';
    if (!nurVor || !rueckwaerts) kante(s.a, s.b, s.m);
    if (!nurVor || rueckwaerts) kante(s.b, s.a, s.m);
  }
  return g;
}
function entfernungen(g, start, max = Infinity) {
  const d = new Map([[start, 0]]);
  const offen = [[0, start]];
  while (offen.length) {
    offen.sort((x, y) => y[0] - x[0]);
    const [dist, k] = offen.pop();
    if (dist > d.get(k) || dist > max) continue;
    for (const [n, m] of g.get(k) ?? []) {
      if (dist + m < (d.get(n) ?? Infinity)) { d.set(n, dist + m); offen.push([dist + m, n]); }
    }
  }
  return d;
}
function komponenten(ws) {
  const g = baueGraph(ws), von = new Map();
  let n = 0;
  for (const start of g.keys()) {
    if (von.has(start)) continue;
    const stapel = [start];
    von.set(start, n);
    while (stapel.length) for (const [k] of g.get(stapel.pop())) if (!von.has(k)) { von.set(k, n); stapel.push(k); }
    n++;
  }
  const liste = Array.from({ length: n }, () => ({ wege: [], m: 0 }));
  for (const w of ws) for (const nr of new Set(w.teile.map((s) => von.get(s.a)))) {
    const eigene = w.teile.filter((s) => von.get(s.a) === nr);
    liste[nr].wege.push(w);
    if (!w.flaeche) liste[nr].m += eigene.reduce((x, s) => x + s.m, 0);
  }
  const rang = liste.map((_, i) => i).sort((x, y) => liste[y].m - liste[x].m);
  const neu = new Map(rang.map((alt, i) => [alt, i]));
  return { liste: rang.map((i) => liste[i]), nr: new Map([...von].map(([k, v]) => [k, neu.get(v)])), g };
}

const netze = {
  besucher: wege.filter((w) => w.klasse === 'besucher'),
  mitZweifel: wege.filter((w) => w.klasse !== 'gesperrt'),
  alle: wege,
};
const K = Object.fromEntries(Object.entries(netze).map(([k, ws]) => [k, komponenten(ws)]));
const V = K.besucher;

let start = EINGANG;
if (!V.g.has(start)) {
  const p = punkt(osm, EINGANG);
  start = null; let min = 10;
  for (const w of netze.besucher) for (const s of w.teile) for (const [k, q] of [[s.a, s.pa], [s.b, s.pb]]) {
    const d = haversine(p, q);
    if (d < min) { min = d; start = k; }
  }
  if (start === null) throw new Error('Haupteingang liegt nicht am Besuchernetz');
}
const hauptNr = V.nr.get(start);
const pos = new Map();
for (const w of wege) for (const s of w.teile) { pos.set(s.a, s.pa); pos.set(s.b, s.pb); }

// ---------- Lücken ----------
const enden = [...V.g.keys()].filter((k) => new Set(V.g.get(k).map(([n]) => n)).size === 1 && typeof k === 'number');
const anKnoten = new Map();
for (const w of netze.besucher) for (const s of w.teile) for (const k of [s.a, s.b]) {
  if (!anKnoten.has(k)) anKnoten.set(k, new Set());
  anKnoten.get(k).add(w);
}
const ebene = (w) => w.tags.layer ?? '0';
const luecken = [];
for (const e of enden) {
  const p = pos.get(e), [eigen] = anKnoten.get(e);
  let bester = null;
  const dist = entfernungen(V.g, e, 1000);
  for (const w of netze.besucher) for (const s of w.teile) {
    if (s.a === e || s.b === e) continue;
    const pr = projiziere(p, s.pa, s.pb);
    if (pr.abstand >= LUECKE_M) continue;
    const umweg = Math.min((dist.get(s.a) ?? Infinity) + pr.t * s.m, (dist.get(s.b) ?? Infinity) + (1 - pr.t) * s.m);
    if (umweg <= UMWEG_M) continue;
    if (!bester || pr.abstand < bester.abstand) {
      const zielKnoten = pr.t === 0 ? s.a : pr.t === 1 ? s.b : null;
      bester = { knoten: e, p, eigen, w, abstand: pr.abstand, punkt: pr.punkt, umweg, zuEnde: enden.includes(zielKnoten) };
    }
  }
  if (bester) luecken.push(bester);
}
luecken.sort((x, y) => x.abstand - y.abstand);

// Kürzester Abstand jeder Insel zur Hauptkomponente
const segH = netze.besucher.flatMap((w) => w.teile).filter((s) => V.nr.get(s.a) === hauptNr);
const inseln = V.liste.map((k, nr) => ({ ...k, nr })).filter((k) => k.nr !== hauptNr).map((k) => {
  let min = { abstand: Infinity };
  for (const s of k.wege.flatMap((w) => w.teile)) for (const h of segH) {
    for (const [p, x, y] of [[s.pa, h.pa, h.pb], [s.pb, h.pa, h.pb], [h.pa, s.pa, s.pb], [h.pb, s.pa, s.pb]]) {
      const pr = projiziere(p, x, y);
      if (pr.abstand < min.abstand) min = { abstand: pr.abstand, von: p, nach: pr.punkt, weg: h.way.id };
    }
  }
  const knoten = k.wege[0].teile[0].a;
  return { ...k, ...min, mitZweifelVerbunden: K.mitZweifel.nr.get(knoten) === K.mitZweifel.nr.get(start) };
});

// Kreuzungen ohne gemeinsamen Node auf gleicher Ebene
const kreuzungen = [];
const segV = linien.filter((w) => w.klasse === 'besucher').flatMap((w) => w.teile);
for (let i = 0; i < segV.length; i++) for (let j = i + 1; j < segV.length; j++) {
  const [s, t] = [segV[i], segV[j]];
  if ([t.a, t.b].includes(s.a) || [t.a, t.b].includes(s.b)) continue;
  const x = schnitt(s.pa, s.pb, t.pa, t.pb);
  if (x === null) continue;
  const p = [s.pa[0] + x * (s.pb[0] - s.pa[0]), s.pa[1] + x * (s.pb[1] - s.pa[1])];
  kreuzungen.push({ s: s.way, t: t.way, p, gleich: ebene(s.way) === ebene(t.way) });
}

// ---------- Einbahn ----------
const hin = entfernungen(baueGraph(netze.besucher, { einbahn: true }), start);
const zurueck = entfernungen(baueGraph(netze.besucher, { einbahn: true, rueckwaerts: true }), start);
const hauptKnoten = [...V.nr].filter(([, n]) => n === hauptNr).map(([k]) => k);
const nichtHin = hauptKnoten.filter((k) => !hin.has(k));
const nichtZurueck = hauptKnoten.filter((k) => !zurueck.has(k));
const wegeVon = (ks) => [...new Set(ks.flatMap((k) => [...anKnoten.get(k)]))];

// ---------- Ohne Treppen ----------
const ohneTreppen = entfernungen(baueGraph(netze.besucher.filter((w) => w.tags.highway !== 'steps'), { einbahn: true }), start);
const nurTreppe = wegeVon([...hin.keys()].filter((k) => !ohneTreppen.has(k))).filter((w) => w.tags.highway !== 'steps' && w.teile.every((s) => !ohneTreppen.has(s.a) || !ohneTreppen.has(s.b)));

// ---------- Flächen und Tiere ----------
const geom = (ref) => {
  const [typ, id] = ref.split('/');
  const o = osm[typ].get(+id);
  if (!o) return null;
  if (typ === 'node') return { o, art: 'Point', c: [punkt(osm, +id)] };
  if (typ === 'way') return { o, art: 'Line', c: o.nodes.map((n) => punkt(osm, n)) };
  return { o, art: 'Line', c: ringe(osm, o).flat().map((n) => punkt(osm, n)) };
};
const abstandZumNetz = (c) => {
  let min = Infinity;
  const nimm = (d) => { if (d < min) min = d; };
  for (const h of segH) for (let i = 0; i < c.length; i++) {
    nimm(projiziere(c[i], h.pa, h.pb).abstand);
    if (i) {
      nimm(projiziere(h.pa, c[i - 1], c[i]).abstand);
      nimm(projiziere(h.pb, c[i - 1], c[i]).abstand);
      if (schnitt(h.pa, h.pb, c[i - 1], c[i]) !== null) return 0;
    }
  }
  return min;
};
for (const t of abgleich.tiere) {
  if (!t.osm.length) continue;
  t.abstand = Math.min(...t.osm.map((ref) => {
    const g = geom(ref);
    if (!g) throw new Error(`${t.name}: ${ref} nicht in den Rohdaten`);
    if (!g.c.some((p) => imRing(p, grenze))) throw new Error(`${t.name}: ${ref} liegt außerhalb des Zoos`);
    return abstandZumNetz(g.c);
  }));
}
const benutzt = new Set(abgleich.tiere.flatMap((t) => t.osm));
const objekte = [];
for (const typ of ['node', 'way', 'relation']) for (const o of osm[typ].values()) {
  if (o.tags.highway || o === zoo || !Object.keys(o.tags).length) continue;
  if (typ === 'relation' && o.members.some((m) => m.type === 'way' && !osm.way.has(m.ref))) continue;
  let g;
  try { g = geom(`${typ}/${o.id}`); } catch { continue; }
  const drin = g?.c.filter((p) => imRing(p, grenze)).length ?? 0;
  if (!drin || drin < g.c.length / 2) continue;
  objekte.push({ ref: `${typ}/${o.id}`, tags: o.tags, ...g });
}
const tierObjekte = objekte.filter((o) => o.tags.attraction === 'animal' || o.tags.zoo);
const nurOsm = tierObjekte.filter((o) => !benutzt.has(o.ref));

// ---------- Gondwanaland ----------
const halle = osm.way.get(760560327).nodes.map((n) => punkt(osm, n));
const mitte = (s) => [(s.pa[0] + s.pb[0]) / 2, (s.pa[1] + s.pb[1]) / 2];
const gWege = wege.filter((w) => w.teile.filter((s) => imRing(mitte(s), halle)).length > w.teile.length / 2);
const gObj = objekte.filter((o) => o.ref !== 'way/760560327' && o.c.filter((p) => imRing(p, halle)).length > o.c.length / 2);

// ---------- Baustellen und Notausgänge ----------
const baustellen = objekte.filter((o) => o.tags.landuse === 'construction' && o.art === 'Line').map((o) => ({
  o, wege: wege.filter((w) => w.teile.some((s) => imRing(s.pa, o.c) || imRing(s.pb, o.c) ||
    o.c.some((c, i) => i && schnitt(s.pa, s.pb, o.c[i - 1], c) !== null))),
}));
const notausgaenge = [...osm.node.values()].filter((n) => n.tags.entrance === 'emergency')
  .map((n) => ({ n, wege: netze.besucher.filter((w) => w.teile.some((s) => s.a === n.id || s.b === n.id)) })).filter((x) => x.wege.length);

// ---------- Ausgabe ----------
const m0 = (x) => Math.round(x).toLocaleString('de-DE');
const m1 = (x) => x.toFixed(1).replace('.', ',');
const sum = (ws) => ws.reduce((x, w) => x + w.m, 0);
const url = (ref) => `[${ref.split('/')[1]}](https://www.openstreetmap.org/${ref})`;
const wl = (w) => url(w.ref);
const ort = ([lon, lat]) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
const zeile = (...c) => `| ${c.join(' | ')} |`;
const tabelle = (kopf, zeilen) => zeilen.length
  ? [zeile(...kopf), zeile(...kopf.map(() => '---')), ...zeilen.map((z) => zeile(...z))].join('\n') : '_keine_';
const verteilung = (ws, key) => {
  const v = new Map();
  for (const w of ws) { const k = w.tags[key] ?? '(ohne)'; const e = v.get(k) ?? [0, 0]; e[0]++; e[1] += w.m; v.set(k, e); }
  return [...v].sort((x, y) => y[1][1] - x[1][1]).map(([k, [n, m]]) => [`\`${k}\``, n, m0(m)]);
};
const merk = (w) => ['name', 'tunnel', 'bridge', 'layer', 'level', 'indoor', 'covered'].filter((k) => w.tags[k]).map((k) => `${k}=${w.tags[k]}`).join(', ') || '–';
const klassen = ['besucher', 'zweifel', 'gesperrt'].map((k) => [k, linien.filter((w) => w.klasse === k)]);
const treppen = linien.filter((w) => w.tags.highway === 'steps' && w.klasse === 'besucher');
const einbahn = linien.filter((w) => w.tags.oneway === 'yes' && w.klasse === 'besucher');
const flaechen = wege.filter((w) => w.flaeche);
const zahl = (t) => abgleich.tiere.filter((x) => x.treffer === t && x.bereich !== 'Gondwanaland').length;
const draussen = abgleich.tiere.filter((x) => x.bereich !== 'Gondwanaland');
const bewertung = await readFile(new URL('data/BEWERTUNG.md', wurzel), 'utf8').catch(() => '');
const barrieren = [...V.nr].filter(([k, n]) => typeof k === 'number' && n === hauptNr && osm.node.get(k).tags.barrier)
  .map(([k]) => osm.node.get(k));

const bericht = `# Datencheck Zoo Leipzig (Phase 1)

Erzeugt von \`npm run bericht\`, nicht von Hand ändern. Der Abschnitt Bewertung kommt aus \`data/BEWERTUNG.md\`.
OSM-Stand: ${osm.stand}. Zooplan-Stand: ${abgleich.zooplan_stand}.
Daten: © OpenStreetMap-Mitwirkende, ODbL.

${bewertung.trim()}

## 1. Wege im Zoogelände

Zugeschnitten auf Relation ${url(`relation/${zoo.id}`)}. ${wege.filter((w) => w.geschnitten).length} Ways wurden an der Grenze gekürzt.

**${linien.length} Wege mit ${m0(sum(linien))} m**, dazu ${flaechen.length} begehbare Flächen (\`area=yes\` oder Multipolygon). Flächen zählen nicht zur Länge, ihr Umriss verbindet aber Wege.

${tabelle(['Einstufung', 'Wege', 'Meter'], klassen.map(([k, ws]) => [k, ws.length, m0(sum(ws))]))}

- **besucher**: Fußweg, Pfad oder Treppe ohne Sperrung
- **zweifel**: \`service\`/\`track\` ohne \`access\`, oder gesperrt mit Ausnahme für Fußgänger
- **gesperrt**: \`access\` oder \`foot\` = \`private\`/\`no\`

### highway

${tabelle(['highway', 'Wege', 'Meter'], verteilung(linien, 'highway'))}

### access

${tabelle(['access', 'Wege', 'Meter'], verteilung(linien, 'access'))}

### Treppen und Einbahn (nur Besucherwege)

- Treppen: ${treppen.length} (${m0(sum(treppen))} m), davon ${treppen.filter((w) => w.tags.step_count).length} mit Stufenzahl
- \`oneway=yes\`: ${einbahn.length} (${m0(sum(einbahn))} m), davon ${einbahn.filter((w) => gWege.includes(w)).length} in Gondwanaland

### Zweifelsfälle

${tabelle(['Way', 'highway', 'access', 'foot', 'Meter'], klassen[1][1].sort((x, y) => y.m - x.m).map((w) => [wl(w), w.tags.highway, w.tags.access ?? '–', w.tags.foot ?? '–', m0(w.m)]))}

## 2. Zusammenhang

${tabelle(['Netz', 'Komponenten', 'größte (m)', 'Anteil'], Object.entries(K).map(([n, k]) => [n, k.liste.length, m0(k.liste[0].m), `${m1(100 * k.liste[0].m / k.liste.reduce((x, y) => x + y.m, 0))} %`]))}

Der Haupteingang (Node ${url(`node/${EINGANG}`)}) liegt in Komponente ${hauptNr + 1} des Besuchernetzes.

### Inseln im Besuchernetz

${tabelle(['Nr.', 'Wege', 'Meter', 'Abstand zum Hauptnetz', 'über Zweifelsfall verbunden', 'Ort'], inseln.map((k) => [k.nr + 1, k.wege.map((w) => `${wl(w)} (${merk(w)})`).join(', '), m0(k.m), `${m1(k.abstand)} m`, k.mitZweifelVerbunden ? 'ja' : 'nein', ort(k.von)]))}

### Verdächtige Lücken

Wegende, das näher als ${LUECKE_M} m an einem anderen Weg liegt, wobei die Strecke im Netz länger als ${UMWEG_M} m ist oder fehlt. ${enden.length} Wegenden geprüft, ${luecken.length} auffällig, davon ${luecken.filter((l) => l.zuEnde).length} Ende an Ende.

${tabelle(['Node', 'Weg', 'nächster Weg', 'Ende an Ende', 'Abstand', 'Strecke im Netz', 'Ort'], luecken.map((l) => [url(`node/${l.knoten}`), `${wl(l.eigen)} (${merk(l.eigen)})`, `${wl(l.w)} (${merk(l.w)})`, l.zuEnde ? 'ja' : 'nein', `${m1(l.abstand)} m`, Number.isFinite(l.umweg) ? `${m0(l.umweg)} m` : 'keine (unter 1 km)', ort(l.p)]))}

### Kreuzungen ohne gemeinsamen Punkt

${kreuzungen.length} Schnitte, davon ${kreuzungen.filter((k) => k.gleich).length} auf derselben Ebene (verdächtig). Verschiedene Ebenen sind Brücken oder Tunnel und in Ordnung.

${tabelle(['Weg', 'Weg', 'Ort'], kreuzungen.filter((k) => k.gleich).map((k) => [`${wl(k.s)} (${merk(k.s)})`, `${wl(k.t)} (${merk(k.t)})`, ort(k.p)]))}

### Einbahn: Erreichbarkeit vom Haupteingang

Knoten der Hauptkomponente: ${hauptKnoten.length}. Mit Einbahnregeln vom Eingang nicht erreichbar: ${nichtHin.length}. Ohne Rückweg zum Eingang: ${nichtZurueck.length}.

- nicht erreichbar, betroffene Wege: ${wegeVon(nichtHin).map(wl).join(', ') || 'keine'}
- kein Rückweg, betroffene Wege: ${wegeVon(nichtZurueck).map(wl).join(', ') || 'keine'}

### Nur über Treppen erreichbar

${nurTreppe.length} Wege (${m0(sum(nurTreppe))} m), sofern die OSM-Einbahnregeln gelten: ${nurTreppe.map((w) => `${wl(w)} (${merk(w)})`).join(', ') || 'keine'}

### Tore und Drehkreuze im Besuchernetz

${tabelle(['Node', 'Art', 'access', 'Ort'], barrieren.map((n) => [url(`node/${n.id}`), n.tags.barrier, n.tags.access ?? '–', ort([n.lon, n.lat])]))}

### Baustellen

${tabelle(['Baustelle', 'Name', 'berührte Wege'], baustellen.map((b) => [url(b.o.ref), b.o.tags.name ?? '–', b.wege.map((w) => `${wl(w)} (${w.klasse})`).join(', ') || 'keine']))}

### Notausgänge, die als Besucherweg zählen würden

${tabelle(['Node', 'Wege'], notausgaenge.map((x) => [url(`node/${x.n.id}`), x.wege.map(wl).join(', ')]))}

## 3. Tiere: Zooplan gegen OSM

Zuordnung von Hand in \`data/zooplan-abgleich.json\`. Ohne Gondwanaland ${draussen.length} Einträge: **${zahl('tier')} als Tier benannt, ${zahl('anlage')} nur als Anlage, ${zahl('fehlt')} fehlen**. „Bild“ heißt: im Plan nur abgebildet, die Bestimmung ist unsicher. Abstand: Gehegerand oder Punkt bis zum nächsten Besucherweg.

${tabelle(['Tier', 'Bereich', 'Plan', 'Quelle', 'in OSM', 'Objekte', 'Abstand', 'Status', 'Hinweis'], draussen.map((t) => [t.name, t.bereich, t.plan_nr, t.quelle, t.treffer, t.osm.map(url).join(', ') || '–', t.abstand === undefined ? '–' : `${m0(t.abstand)} m`, t.status ?? '–', t.hinweis ?? '–']))}

### In OSM, aber nicht im Abgleich

${tabelle(['Objekt', 'Name', 'species', 'note'], nurOsm.map((o) => [url(o.ref), o.tags.name ?? '(ohne Namen)', o.tags.species ?? '–', o.tags.note ?? '–']))}

## 4. Gondwanaland

Halle: ${url('way/760560327')}. Darin ${gWege.length} Wege (${m0(sum(gWege.filter((w) => !w.flaeche)))} m), davon ${gWege.filter((w) => V.nr.get(w.teile[0].a) === hauptNr && w.klasse === 'besucher').length} Besucherwege mit Anschluss an das Hauptnetz, und ${gObj.length} weitere Objekte.

${tabelle(['Weg', 'Einstufung', 'Merkmale', 'Einbahn', 'Meter'], gWege.map((w) => [wl(w), w.klasse, `${w.tags.highway}, ${merk(w)}`, w.tags.oneway ?? '–', w.flaeche ? 'Fläche' : m0(w.m)]))}

Benannte Objekte in der Halle: ${gObj.filter((o) => o.tags.name).map((o) => `${o.tags.name} (${url(o.ref)})`).join(', ') || 'keine'}.

Tiere laut Plan in der Halle: ${abgleich.tiere.filter((t) => t.bereich === 'Gondwanaland').map((t) => `${t.name} (${t.treffer})`).join(', ')}.
`;
await writeFile(new URL('data/REPORT.md', wurzel), bericht);

// GeoJSON (abgeleitete Daten, ODbL)
const feature = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const wegFeatures = [];
for (const w of wege) {
  let lauf = null;
  for (const s of w.teile) {
    const nr = V.nr.get(s.a);
    if (lauf && lauf.ende === s.a) { lauf.c.push(s.pb); lauf.nodes.push(s.b); lauf.ende = s.b; continue; }
    lauf = { c: [s.pa, s.pb], nodes: [s.a, s.b], ende: s.b };
    wegFeatures.push(feature({ type: 'LineString', coordinates: lauf.c }, {
      art: 'weg', osm: w.ref, klasse: w.klasse, flaeche: w.flaeche, komponente: w.klasse === 'besucher' ? nr + 1 : null, nodes: lauf.nodes, tags: w.tags,
    }));
  }
}
const flaechenArt = (t) => t.attraction === 'animal' || t.zoo ? 'gehege' : t.natural === 'water' || t.landuse === 'basin' || t.water ? 'wasser'
  : t.building ? 'gebaeude' : t.amenity === 'toilets' ? 'wc' : t.landuse === 'construction' ? 'baustelle' : null;
const objFeatures = objekte.map((o) => [benutzt.has(o.ref) && !o.tags.building ? 'gehege' : flaechenArt(o.tags), o]).filter(([a]) => a).flatMap(([art, o]) => {
  const p = { art, osm: o.ref, tags: o.tags };
  if (o.art === 'Point') return [feature({ type: 'Point', coordinates: o.c[0] }, p)];
  if (o.o.type === 'way') {
    const zu = o.o.nodes[0] === o.o.nodes.at(-1);
    return [feature(zu ? { type: 'Polygon', coordinates: [o.c] } : { type: 'LineString', coordinates: o.c }, p)];
  }
  const auf = (r) => ringe(osm, o.o, r).map((x) => x.map((n) => punkt(osm, n)));
  const innen = auf('inner');
  return auf('outer').map((r) => feature({ type: 'Polygon', coordinates: [r, ...innen.filter((i) => imRing(i[0], r))] }, p));
});
const geojson = {
  type: 'FeatureCollection', attribution: '© OpenStreetMap-Mitwirkende, ODbL 1.0', osm_stand: osm.stand,
  features: [feature({ type: 'Polygon', coordinates: [grenze] }, { art: 'grenze', osm: `relation/${zoo.id}` }), ...objFeatures, ...wegFeatures],
};
await writeFile(new URL('data/osm/zoo.geojson', wurzel), JSON.stringify(geojson) + '\n');

// ---------- Vorschau ----------
const xy = (p) => { const [x, y] = zuMeter(p); return [+x.toFixed(2), +(-y).toFixed(2)]; };
const daten = {
  stand: osm.stand,
  features: geojson.features.map(({ geometry: g, properties: p }) => ({
    ...p, nodes: undefined, typ: g.type,
    c: g.type === 'Point' ? xy(g.coordinates) : g.type === 'Polygon' ? g.coordinates.map((r) => r.map(xy)) : g.coordinates.map(xy),
  })),
  luecken: luecken.map((l) => ({ a: xy(l.p), b: xy(l.punkt), text: `Lücke ${m1(l.abstand)} m: ${l.eigen.ref} → ${l.w.ref}` })),
  kreuzungen: kreuzungen.filter((k) => k.gleich).map((k) => ({ a: xy(k.p), text: `Kreuzung ohne Punkt: ${k.s.ref} × ${k.t.ref}` })),
  eingang: xy(pos.get(start)),
  komponenten: V.liste.map((k) => ({ m: Math.round(k.m), wege: k.wege.length })),
};
const vorlage = await readFile(new URL('scripts/vorschau.html', wurzel), 'utf8');
await mkdir(new URL('vorschau/', wurzel), { recursive: true });
await writeFile(new URL('vorschau/index.html', wurzel), vorlage.replace('/*DATEN*/null', () => JSON.stringify(daten).replaceAll('<', '\\u003c')));

console.log(`Wege ${linien.length} (${m0(sum(linien))} m), Komponenten ${V.liste.length}, Inseln ${inseln.length}, Lücken ${luecken.length}, ` +
  `Kreuzungen gleiche Ebene ${kreuzungen.filter((k) => k.gleich).length}, Start ${start}, Haupt ${hauptNr + 1}`);
