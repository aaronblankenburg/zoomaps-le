#!/usr/bin/env node
// Phase 1: evaluates the stored raw OSM data (offline) and writes
//   data/REPORT.md, data/osm/zoo.geojson and preview/index.html
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { haversine, inRing, projectPoint, intersection, toMetres } from '../src/lib/geo.ts';
import { loadOsm, point, rings } from './lib/osm.mjs';
import { loadPaths } from './lib/paths.mjs';

const root = new URL('../', import.meta.url);
const osm = await loadOsm();
const comparison = JSON.parse(await readFile(new URL('data/zoo-map-comparison.json', root), 'utf8'));
const ENTRANCE = 2419480991; // entrance=main at the main entrance
const GAP_M = 5;
const DETOUR_M = 25; // less than 5 m as the crow flies but more than that to walk = suspicious

const { paths, boundary, zoo } = loadPaths(osm);
const lines = paths.filter((w) => !w.areaFeature);

// ---------- Graph helpers ----------
function buildGraph(ws, { oneWay = false, backwards = false } = {}) {
  const g = new Map();
  const edge = (a, b, m) => { if (!g.has(a)) g.set(a, []); g.get(a).push([b, m]); };
  for (const w of ws) for (const s of w.parts) {
    if (!g.has(s.a)) g.set(s.a, []);
    if (!g.has(s.b)) g.set(s.b, []);
    const onlyForward = oneWay && w.tags.oneway === 'yes';
    if (!onlyForward || !backwards) edge(s.a, s.b, s.m);
    if (!onlyForward || backwards) edge(s.b, s.a, s.m);
  }
  return g;
}
function distances(g, start, max = Infinity) {
  const d = new Map([[start, 0]]);
  const queue = [[0, start]];
  while (queue.length) {
    queue.sort((x, y) => y[0] - x[0]);
    const [dist, k] = queue.pop();
    if (dist > d.get(k) || dist > max) continue;
    for (const [n, m] of g.get(k) ?? []) {
      if (dist + m < (d.get(n) ?? Infinity)) { d.set(n, dist + m); queue.push([dist + m, n]); }
    }
  }
  return d;
}
function components(ws) {
  const g = buildGraph(ws), componentOf = new Map();
  let n = 0;
  for (const start of g.keys()) {
    if (componentOf.has(start)) continue;
    const stack = [start];
    componentOf.set(start, n);
    while (stack.length) for (const [k] of g.get(stack.pop())) if (!componentOf.has(k)) { componentOf.set(k, n); stack.push(k); }
    n++;
  }
  const list = Array.from({ length: n }, () => ({ paths: [], m: 0 }));
  for (const w of ws) for (const index of new Set(w.parts.map((s) => componentOf.get(s.a)))) {
    const own = w.parts.filter((s) => componentOf.get(s.a) === index);
    list[index].paths.push(w);
    if (!w.areaFeature) list[index].m += own.reduce((x, s) => x + s.m, 0);
  }
  const rank = list.map((_, i) => i).sort((x, y) => list[y].m - list[x].m);
  const fresh = new Map(rank.map((old, i) => [old, i]));
  return { list: rank.map((i) => list[i]), index: new Map([...componentOf].map(([k, v]) => [k, fresh.get(v)])), g };
}

const networks = {
  visitor: paths.filter((w) => w.accessClass === 'visitor'),
  withDoubtful: paths.filter((w) => w.accessClass !== 'blocked'),
  all: paths,
};
const K = Object.fromEntries(Object.entries(networks).map(([k, ws]) => [k, components(ws)]));
const V = K.visitor;

let start = ENTRANCE;
if (!V.g.has(start)) {
  const p = point(osm, ENTRANCE);
  start = null; let min = 10;
  for (const w of networks.visitor) for (const s of w.parts) for (const [k, q] of [[s.a, s.pa], [s.b, s.pb]]) {
    const d = haversine(p, q);
    if (d < min) { min = d; start = k; }
  }
  if (start === null) throw new Error('Main entrance is not on the visitor network');
}
const mainNumber = V.index.get(start);
const pos = new Map();
for (const w of paths) for (const s of w.parts) { pos.set(s.a, s.pa); pos.set(s.b, s.pb); }

// ---------- Gaps ----------
const ends = [...V.g.keys()].filter((k) => new Set(V.g.get(k).map(([n]) => n)).size === 1 && typeof k === 'number');
const atVertex = new Map();
for (const w of networks.visitor) for (const s of w.parts) for (const k of [s.a, s.b]) {
  if (!atVertex.has(k)) atVertex.set(k, new Set());
  atVertex.get(k).add(w);
}
const level = (w) => w.tags.layer ?? '0';
const gaps = [];
for (const e of ends) {
  const p = pos.get(e), [ownVertex] = atVertex.get(e);
  let nearest = null;
  const dist = distances(V.g, e, 1000);
  for (const w of networks.visitor) for (const s of w.parts) {
    if (s.a === e || s.b === e) continue;
    const pr = projectPoint(p, s.pa, s.pb);
    if (pr.offset >= GAP_M) continue;
    const detour = Math.min((dist.get(s.a) ?? Infinity) + pr.t * s.m, (dist.get(s.b) ?? Infinity) + (1 - pr.t) * s.m);
    if (detour <= DETOUR_M) continue;
    if (!nearest || pr.offset < nearest.offset) {
      const targetVertex = pr.t === 0 ? s.a : pr.t === 1 ? s.b : null;
      nearest = { vertices: e, p, ownVertex, w, offset: pr.offset, point: pr.point, detour, finished: ends.includes(targetVertex) };
    }
  }
  if (nearest) gaps.push(nearest);
}
gaps.sort((x, y) => x.offset - y.offset);

// Shortest distance from each island to the main component
const segH = networks.visitor.flatMap((w) => w.parts).filter((s) => V.index.get(s.a) === mainNumber);
const islands = V.list.map((k, index) => ({ ...k, index })).filter((k) => k.index !== mainNumber).map((k) => {
  let min = { offset: Infinity };
  for (const s of k.paths.flatMap((w) => w.parts)) for (const h of segH) {
    for (const [p, x, y] of [[s.pa, h.pa, h.pb], [s.pb, h.pa, h.pb], [h.pa, s.pa, s.pb], [h.pb, s.pa, s.pb]]) {
      const pr = projectPoint(p, x, y);
      if (pr.offset < min.offset) min = { offset: pr.offset, componentOf: p, to: pr.point, path: h.way.id };
    }
  }
  const vertices = k.paths[0].parts[0].a;
  return { ...k, ...min, joinedWithDoubtful: K.withDoubtful.index.get(vertices) === K.withDoubtful.index.get(start) };
});

// Crossings on the same level without a shared node
const crossings = [];
const segV = lines.filter((w) => w.accessClass === 'visitor').flatMap((w) => w.parts);
for (let i = 0; i < segV.length; i++) for (let j = i + 1; j < segV.length; j++) {
  const [s, t] = [segV[i], segV[j]];
  if ([t.a, t.b].includes(s.a) || [t.a, t.b].includes(s.b)) continue;
  const x = intersection(s.pa, s.pb, t.pa, t.pb);
  if (x === null) continue;
  const p = [s.pa[0] + x * (s.pb[0] - s.pa[0]), s.pa[1] + x * (s.pb[1] - s.pa[1])];
  crossings.push({ s: s.way, t: t.way, p, equalTo: level(s.way) === level(t.way) });
}

// ---------- One-way ----------
const outward = distances(buildGraph(networks.visitor, { oneWay: true }), start);
const back = distances(buildGraph(networks.visitor, { oneWay: true, backwards: true }), start);
const mainVertices = [...V.index].filter(([, n]) => n === mainNumber).map(([k]) => k);
const unreachable = mainVertices.filter((k) => !outward.has(k));
const noReturn = mainVertices.filter((k) => !back.has(k));
const pathsOf = (ks) => [...new Set(ks.flatMap((k) => [...atVertex.get(k)]))];

// ---------- Without stairs ----------
const withoutStairs = distances(buildGraph(networks.visitor.filter((w) => w.tags.highway !== 'steps'), { oneWay: true }), start);
const stairsOnly = pathsOf([...outward.keys()].filter((k) => !withoutStairs.has(k))).filter((w) => w.tags.highway !== 'steps' && w.parts.every((s) => !withoutStairs.has(s.a) || !withoutStairs.has(s.b)));

// ---------- Areas and animals ----------
const geom = (ref) => {
  const [type, id] = ref.split('/');
  const o = osm[type].get(+id);
  if (!o) return null;
  if (type === 'node') return { o, kind: 'Point', c: [point(osm, +id)] };
  if (type === 'way') return { o, kind: 'Line', c: o.nodes.map((n) => point(osm, n)) };
  return { o, kind: 'Line', c: rings(osm, o).flat().map((n) => point(osm, n)) };
};
const distanceToNetwork = (c) => {
  let min = Infinity;
  const take = (d) => { if (d < min) min = d; };
  for (const h of segH) for (let i = 0; i < c.length; i++) {
    take(projectPoint(c[i], h.pa, h.pb).offset);
    if (i) {
      take(projectPoint(h.pa, c[i - 1], c[i]).offset);
      take(projectPoint(h.pb, c[i - 1], c[i]).offset);
      if (intersection(h.pa, h.pb, c[i - 1], c[i]) !== null) return 0;
    }
  }
  return min;
};
for (const t of comparison.animals) {
  if (!t.osm.length) continue;
  t.offset = Math.min(...t.osm.map((ref) => {
    const g = geom(ref);
    if (!g) throw new Error(`${t.name}: ${ref} not in the raw data`);
    if (!g.c.some((p) => inRing(p, boundary))) throw new Error(`${t.name}: ${ref} lies outside the zoo`);
    return distanceToNetwork(g.c);
  }));
}
const used = new Set(comparison.animals.flatMap((t) => t.osm));
const objects = [];
for (const type of ['node', 'way', 'relation']) for (const o of osm[type].values()) {
  if (o.tags.highway || o === zoo || !Object.keys(o.tags).length) continue;
  if (type === 'relation' && o.members.some((m) => m.type === 'way' && !osm.way.has(m.ref))) continue;
  let g;
  try { g = geom(`${type}/${o.id}`); } catch { continue; }
  const inside = g?.c.filter((p) => inRing(p, boundary)).length ?? 0;
  if (!inside || inside < g.c.length / 2) continue;
  objects.push({ ref: `${type}/${o.id}`, tags: o.tags, ...g });
}
const animalObjects = objects.filter((o) => o.tags.attraction === 'animal' || o.tags.zoo);
const osmOnly = animalObjects.filter((o) => !used.has(o.ref));

// ---------- Gondwanaland ----------
const hall = osm.way.get(760560327).nodes.map((n) => point(osm, n));
const centre = (s) => [(s.pa[0] + s.pb[0]) / 2, (s.pa[1] + s.pb[1]) / 2];
const hallPaths = paths.filter((w) => w.parts.filter((s) => inRing(centre(s), hall)).length > w.parts.length / 2);
const hallObjects = objects.filter((o) => o.ref !== 'way/760560327' && o.c.filter((p) => inRing(p, hall)).length > o.c.length / 2);

// ---------- Construction sites and emergency exits ----------
const constructionSites = objects.filter((o) => o.tags.landuse === 'construction' && o.kind === 'Line').map((o) => ({
  o, paths: paths.filter((w) => w.parts.some((s) => inRing(s.pa, o.c) || inRing(s.pb, o.c) ||
    o.c.some((c, i) => i && intersection(s.pa, s.pb, o.c[i - 1], c) !== null))),
}));
const emergencyExits = [...osm.node.values()].filter((n) => n.tags.entrance === 'emergency')
  .map((n) => ({ n, paths: networks.visitor.filter((w) => w.parts.some((s) => s.a === n.id || s.b === n.id)) })).filter((x) => x.paths.length);

// ---------- Output ----------
const m0 = (x) => Math.round(x).toLocaleString('de-DE');
const m1 = (x) => x.toFixed(1).replace('.', ',');
const sum = (ws) => ws.reduce((x, w) => x + w.m, 0);
const url = (ref) => `[${ref.split('/')[1]}](https://www.openstreetmap.org/${ref})`;
const wl = (w) => url(w.ref);
const place = ([lon, lat]) => `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
const row = (...c) => `| ${c.join(' | ')} |`;
const table = (head, rows) => rows.length
  ? [row(...head), row(...head.map(() => '---')), ...rows.map((z) => row(...z))].join('\n') : '_keine_';
const distribution = (ws, key) => {
  const v = new Map();
  for (const w of ws) { const k = w.tags[key] ?? '(ohne)'; const e = v.get(k) ?? [0, 0]; e[0]++; e[1] += w.m; v.set(k, e); }
  return [...v].sort((x, y) => y[1][1] - x[1][1]).map(([k, [n, m]]) => [`\`${k}\``, n, m0(m)]);
};
const notableTags = (w) => ['name', 'tunnel', 'bridge', 'layer', 'level', 'indoor', 'covered'].filter((k) => w.tags[k]).map((k) => `${k}=${w.tags[k]}`).join(', ') || '–';
const classes = ['visitor', 'doubtful', 'blocked'].map((k) => [k, lines.filter((w) => w.accessClass === k)]);
const stairways = lines.filter((w) => w.tags.highway === 'steps' && w.accessClass === 'visitor');
const oneWay = lines.filter((w) => w.tags.oneway === 'yes' && w.accessClass === 'visitor');
const areas = paths.filter((w) => w.areaFeature);
const count = (t) => comparison.animals.filter((x) => x.match === t && x.zone !== 'Gondwanaland').length;
const outdoors = comparison.animals.filter((x) => x.zone !== 'Gondwanaland');
const rating = await readFile(new URL('data/ASSESSMENT.md', root), 'utf8').catch(() => '');
const barriers = [...V.index].filter(([k, n]) => typeof k === 'number' && n === mainNumber && osm.node.get(k).tags.barrier)
  .map(([k]) => osm.node.get(k));

const report = `# Datencheck Zoo Leipzig (Phase 1)

Erzeugt von \`npm run report\`, nicht von Hand ändern. Der Abschnitt Bewertung kommt aus \`data/ASSESSMENT.md\`.
OSM-Stand: ${osm.asOf}. Zooplan-Stand: ${comparison.zoo_map_as_of}.
Daten: © OpenStreetMap-Mitwirkende, ODbL.

${rating.trim()}

## 1. Wege im Zoogelände

Zugeschnitten auf Relation ${url(`relation/${zoo.id}`)}. ${paths.filter((w) => w.clipped).length} Ways wurden an der Grenze gekürzt.

**${lines.length} Wege mit ${m0(sum(lines))} m**, dazu ${areas.length} begehbare Flächen (\`area=yes\` oder Multipolygon). Flächen zählen nicht zur Länge, ihr Umriss verbindet aber Wege.

${table(['Einstufung', 'Wege', 'Meter'], classes.map(([k, ws]) => [k, ws.length, m0(sum(ws))]))}

- **besucher**: Fußweg, Pfad oder Treppe ohne Sperrung
- **zweifel**: \`service\`/\`track\` ohne \`access\`, oder gesperrt mit Ausnahme für Fußgänger
- **gesperrt**: \`access\` oder \`foot\` = \`private\`/\`no\`

### highway

${table(['highway', 'Wege', 'Meter'], distribution(lines, 'highway'))}

### access

${table(['access', 'Wege', 'Meter'], distribution(lines, 'access'))}

### Treppen und Einbahn (nur Besucherwege)

- Treppen: ${stairways.length} (${m0(sum(stairways))} m), davon ${stairways.filter((w) => w.tags.step_count).length} mit Stufenzahl
- \`oneway=yes\`: ${oneWay.length} (${m0(sum(oneWay))} m), davon ${oneWay.filter((w) => hallPaths.includes(w)).length} in Gondwanaland

### Zweifelsfälle

${table(['Way', 'highway', 'access', 'foot', 'Meter'], classes[1][1].sort((x, y) => y.m - x.m).map((w) => [wl(w), w.tags.highway, w.tags.access ?? '–', w.tags.foot ?? '–', m0(w.m)]))}

## 2. Zusammenhang

${table(['Netz', 'Komponenten', 'größte (m)', 'Anteil'], Object.entries(K).map(([n, k]) => [n, k.list.length, m0(k.list[0].m), `${m1(100 * k.list[0].m / k.list.reduce((x, y) => x + y.m, 0))} %`]))}

Der Haupteingang (Node ${url(`node/${ENTRANCE}`)}) liegt in Komponente ${mainNumber + 1} des Besuchernetzes.

### Inseln im Besuchernetz

${table(['Nr.', 'Wege', 'Meter', 'Abstand zum Hauptnetz', 'über Zweifelsfall verbunden', 'Ort'], islands.map((k) => [k.index + 1, k.paths.map((w) => `${wl(w)} (${notableTags(w)})`).join(', '), m0(k.m), `${m1(k.offset)} m`, k.joinedWithDoubtful ? 'ja' : 'nein', place(k.componentOf)]))}

### Verdächtige Lücken

Wegende, das näher als ${GAP_M} m an einem anderen Weg liegt, wobei die Strecke im Netz länger als ${DETOUR_M} m ist oder fehlt. ${ends.length} Wegenden geprüft, ${gaps.length} auffällig, davon ${gaps.filter((l) => l.finished).length} Ende an Ende.

${table(['Node', 'Weg', 'nächster Weg', 'Ende an Ende', 'Abstand', 'Strecke im Netz', 'Ort'], gaps.map((l) => [url(`node/${l.vertices}`), `${wl(l.ownVertex)} (${notableTags(l.ownVertex)})`, `${wl(l.w)} (${notableTags(l.w)})`, l.finished ? 'ja' : 'nein', `${m1(l.offset)} m`, Number.isFinite(l.detour) ? `${m0(l.detour)} m` : 'keine (unter 1 km)', place(l.p)]))}

### Kreuzungen ohne gemeinsamen Punkt

${crossings.length} Schnitte, davon ${crossings.filter((k) => k.equalTo).length} auf derselben Ebene (verdächtig). Verschiedene Ebenen sind Brücken oder Tunnel und in Ordnung.

${table(['Weg', 'Weg', 'Ort'], crossings.filter((k) => k.equalTo).map((k) => [`${wl(k.s)} (${notableTags(k.s)})`, `${wl(k.t)} (${notableTags(k.t)})`, place(k.p)]))}

### Einbahn: Erreichbarkeit vom Haupteingang

Knoten der Hauptkomponente: ${mainVertices.length}. Mit Einbahnregeln vom Eingang nicht erreichbar: ${unreachable.length}. Ohne Rückweg zum Eingang: ${noReturn.length}.

- nicht erreichbar, betroffene Wege: ${pathsOf(unreachable).map(wl).join(', ') || 'keine'}
- kein Rückweg, betroffene Wege: ${pathsOf(noReturn).map(wl).join(', ') || 'keine'}

### Nur über Treppen erreichbar

${stairsOnly.length} Wege (${m0(sum(stairsOnly))} m), sofern die OSM-Einbahnregeln gelten: ${stairsOnly.map((w) => `${wl(w)} (${notableTags(w)})`).join(', ') || 'keine'}

### Tore und Drehkreuze im Besuchernetz

${table(['Node', 'Art', 'access', 'Ort'], barriers.map((n) => [url(`node/${n.id}`), n.tags.barrier, n.tags.access ?? '–', place([n.lon, n.lat])]))}

### Baustellen

${table(['Baustelle', 'Name', 'berührte Wege'], constructionSites.map((b) => [url(b.o.ref), b.o.tags.name ?? '–', b.paths.map((w) => `${wl(w)} (${w.accessClass})`).join(', ') || 'keine']))}

### Notausgänge, die als Besucherweg zählen würden

${table(['Node', 'Wege'], emergencyExits.map((x) => [url(`node/${x.n.id}`), x.paths.map(wl).join(', ')]))}

## 3. Tiere: Zooplan gegen OSM

Zuordnung von Hand in \`data/zoo-map-comparison.json\`. Ohne Gondwanaland ${outdoors.length} Einträge: **${count('animal')} als Tier benannt, ${count('structure')} nur als Anlage, ${count('missing')} fehlen**. „Bild“ heißt: im Plan nur abgebildet, die Bestimmung ist unsicher. Abstand: Gehegerand oder Punkt bis zum nächsten Besucherweg.

${table(['Tier', 'Bereich', 'Plan', 'Quelle', 'in OSM', 'Objekte', 'Abstand', 'Status', 'Hinweis'], outdoors.map((t) => [t.name, t.zone, t.plan_no, t.source, t.match, t.osm.map(url).join(', ') || '–', t.offset === undefined ? '–' : `${m0(t.offset)} m`, t.status ?? '–', t.hint ?? '–']))}

### In OSM, aber nicht im Abgleich

${table(['Objekt', 'Name', 'species', 'note'], osmOnly.map((o) => [url(o.ref), o.tags.name ?? '(ohne Namen)', o.tags.species ?? '–', o.tags.note ?? '–']))}

## 4. Gondwanaland

Halle: ${url('way/760560327')}. Darin ${hallPaths.length} Wege (${m0(sum(hallPaths.filter((w) => !w.areaFeature)))} m), davon ${hallPaths.filter((w) => V.index.get(w.parts[0].a) === mainNumber && w.accessClass === 'visitor').length} Besucherwege mit Anschluss an das Hauptnetz, und ${hallObjects.length} weitere Objekte.

${table(['Weg', 'Einstufung', 'Merkmale', 'Einbahn', 'Meter'], hallPaths.map((w) => [wl(w), w.accessClass, `${w.tags.highway}, ${notableTags(w)}`, w.tags.oneway ?? '–', w.areaFeature ? 'Fläche' : m0(w.m)]))}

Benannte Objekte in der Halle: ${hallObjects.filter((o) => o.tags.name).map((o) => `${o.tags.name} (${url(o.ref)})`).join(', ') || 'keine'}.

Tiere laut Plan in der Halle: ${comparison.animals.filter((t) => t.zone === 'Gondwanaland').map((t) => `${t.name} (${t.match})`).join(', ')}.
`;
await writeFile(new URL('data/REPORT.md', root), report);

// GeoJSON (derived data, ODbL)
const feature = (geometry, properties) => ({ type: 'Feature', geometry, properties });
const pathFeatures = [];
for (const w of paths) {
  let run = null;
  for (const s of w.parts) {
    const index = V.index.get(s.a);
    if (run && run.end === s.a) { run.c.push(s.pb); run.nodes.push(s.b); run.end = s.b; continue; }
    run = { c: [s.pa, s.pb], nodes: [s.a, s.b], end: s.b };
    pathFeatures.push(feature({ type: 'LineString', coordinates: run.c }, {
      kind: 'path', osm: w.ref, accessClass: w.accessClass, areaFeature: w.areaFeature, component: w.accessClass === 'visitor' ? index + 1 : null, nodes: run.nodes, tags: w.tags,
    }));
  }
}
const areaKind = (t) => t.attraction === 'animal' || t.zoo ? 'enclosure' : t.natural === 'water' || t.landuse === 'basin' || t.water ? 'water'
  : t.building ? 'building' : t.amenity === 'toilets' ? 'wc' : t.landuse === 'construction' ? 'construction' : null;
const objectFeatures = objects.map((o) => [used.has(o.ref) && !o.tags.building ? 'enclosure' : areaKind(o.tags), o]).filter(([a]) => a).flatMap(([kind, o]) => {
  const p = { kind, osm: o.ref, tags: o.tags };
  if (o.kind === 'Point') return [feature({ type: 'Point', coordinates: o.c[0] }, p)];
  if (o.o.type === 'way') {
    const isClosed = o.o.nodes[0] === o.o.nodes.at(-1);
    return [feature(isClosed ? { type: 'Polygon', coordinates: [o.c] } : { type: 'LineString', coordinates: o.c }, p)];
  }
  const ringsOf = (r) => rings(osm, o.o, r).map((x) => x.map((n) => point(osm, n)));
  const indoor = ringsOf('inner');
  return ringsOf('outer').map((r) => feature({ type: 'Polygon', coordinates: [r, ...indoor.filter((i) => inRing(i[0], r))] }, p));
});
const geojson = {
  type: 'FeatureCollection', attribution: '© OpenStreetMap-Mitwirkende, ODbL 1.0', osm_as_of: osm.asOf,
  features: [feature({ type: 'Polygon', coordinates: [boundary] }, { kind: 'boundary', osm: `relation/${zoo.id}` }), ...objectFeatures, ...pathFeatures],
};
await writeFile(new URL('data/osm/zoo.geojson', root), JSON.stringify(geojson) + '\n');

// ---------- Preview ----------
const animals = JSON.parse(await readFile(new URL('data/animals.json', root), 'utf8').catch(() => '{"tiere":[]}')).animals;
const xy = (p) => { const [x, y] = toMetres(p); return [+x.toFixed(2), +(-y).toFixed(2)]; };
const data = {
  asOf: osm.asOf,
  features: geojson.features.map(({ geometry: g, properties: p }) => ({
    ...p, nodes: undefined, type: g.type,
    c: g.type === 'Point' ? xy(g.coordinates) : g.type === 'Polygon' ? g.coordinates.map((r) => r.map(xy)) : g.coordinates.map(xy),
  })),
  gaps: gaps.map((l) => ({ a: xy(l.p), b: xy(l.point), text: `Lücke ${m1(l.offset)} m: ${l.ownVertex.ref} → ${l.w.ref}` })),
  crossings: crossings.filter((k) => k.equalTo).map((k) => ({ a: xy(k.p), text: `Kreuzung ohne Punkt: ${k.s.ref} × ${k.t.ref}` })),
  viewpoints: animals.flatMap((t) => t.viewpoints.map((s, i) => ({
    a: xy([s.lon, s.lat]), name: t.name, tags: { id: t.id, point: i + 1, status: t.status, verified: s.verified, lat: s.lat, lon: s.lon },
  }))),
  entranceId: xy(pos.get(start)),
  components: V.list.map((k) => ({ m: Math.round(k.m), paths: k.paths.length })),
};
const template = await readFile(new URL('scripts/preview.html', root), 'utf8');
await mkdir(new URL('vorschau/', root), { recursive: true });
await writeFile(new URL('preview/index.html', root), template.replace('/*DATA*/null', () => JSON.stringify(data).replaceAll('<', '\\u003c')));

console.log(`Paths ${lines.length} (${m0(sum(lines))} m), components ${V.list.length}, islands ${islands.length}, gaps ${gaps.length}, ` +
  `Crossings on the same level ${crossings.filter((k) => k.equalTo).length}, Start ${start}, main ${mainNumber + 1}`);
