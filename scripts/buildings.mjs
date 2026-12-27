// Turns the official LoD2 building models into data/buildings.json. By hand only, the build does not need it:
// node scripts/buildings.mjs <lod2_33316_5690_2_sn.gml> <lod2_33316_5692_2_sn.gml>   (download: see README)
import { readFileSync, writeFileSync } from 'node:fs';
import earcut from 'earcut';

const MARGIN = 80; // Neighbouring houses up to this many metres outside the zoo.
const LOW = 3; // Height of small buildings that only OSM knows.
const map = JSON.parse(readFileSync(new URL('../data/map.json', import.meta.url), 'utf8'));
const rad = Math.PI / 180, ORIGIN = [12.37, 51.35], A = 6378137, scale = Math.cos(ORIGIN[1] * rad);

/** ETRS89 / UTM 33N. */
function utm(lon, lat) {
  const f = 1 / 298.257222101, e2 = f * (2 - f), k = 0.9996, p = lat * rad, l = (lon - 15) * rad;
  const n = A / Math.sqrt(1 - e2 * Math.sin(p) ** 2), t = Math.tan(p) ** 2, ep = e2 / (1 - e2), c = ep * Math.cos(p) ** 2, a = Math.cos(p) * l;
  const m = A * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * p - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * p) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * p) - 35 * e2 ** 3 / 3072 * Math.sin(6 * p));
  return [500000 + k * n * (a + (1 - t + c) * a ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * ep) * a ** 5 / 120),
    k * (m + n * Math.tan(p) * (a * a / 2 + (5 - t + 9 * c + 4 * c * c) * a ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * ep) * a ** 6 / 720))];
}
/** Inverse by Newton's method, exact to well below a millimetre. */
function lonLat(x, y) {
  let [lon, lat] = ORIGIN;
  for (let i = 0; i < 6; i++) {
    const h = 1e-5, [u, v] = utm(lon, lat), [ux, vx] = utm(lon + h, lat), [uy, vy] = utm(lon, lat + h);
    const a = (ux - u) / h, b = (uy - u) / h, c = (vx - v) / h, d = (vy - v) / h, q = a * d - b * c;
    lon += (d * (x - u) - b * (y - v)) / q; lat += (a * (y - v) - c * (x - u)) / q;
  }
  return [lon, lat];
}
// Metres east and north of the origin, in the projection of the map.
const north = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * rad / 2)) * A * scale;
const local = ([lon, lat]) => [(lon - ORIGIN[0]) * rad * A * scale, north(lat) - north(ORIGIN[1])];
const inside = ([x, y], ring) => { let i = false; for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) if ((ring[a][1] > y) !== (ring[b][1] > y) && x < (ring[b][0] - ring[a][0]) * (y - ring[a][1]) / (ring[b][1] - ring[a][1]) + ring[a][0]) i = !i; return i; };
const toEdge = ([x, y], ring) => Math.min(...ring.map((a, i) => { const b = ring[(i + 1) % ring.length], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); }));
const middle = (p) => [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / p.length);

const zoo = map.boundary.map(local), zones = map.areas.features.filter((f) => f.properties.zone).map((f) => [f.geometry.coordinates[0].map(local), f.properties.zone]);
// Whoever has a path or animals inside opens up in the 3D view: a point every metre on all paths, and all places and viewpoints of animals.
const steps = map.paths.features.flatMap((f) => { const c = f.geometry.coordinates.map(local); return c.slice(1).flatMap((b, i) => { const a = c[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); return Array.from({ length: n }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }); });
const spots = [...JSON.parse(readFileSync(new URL('../data/animals.json', import.meta.url), 'utf8')).animals.flatMap((t) => [...t.viewpoints, ...(t.places ?? [])].map((p) => local([p.lon, p.lat]))),
  ...map.points.features.filter((f) => f.properties.animals).map((f) => local(f.geometry.coordinates))];
const houses = map.areas.features.filter((f) => f.properties.animals).map((f) => f.geometry.coordinates[0].map(local));
const within = (p, rings) => rings.some((r) => inside(p, r));
const canOpen = (rings) => steps.filter((p) => within(p, rings)).length >= 4 || spots.some((p) => within(p, rings)) || houses.some((h) => h.filter((p) => within(p, rings) || Math.min(...rings.map((r) => toEdge(p, r))) < 1).length > h.length * 0.6);

const buildings = [];
/** surfaces: [kind, rings of [east, north, up]] */
function add(surfaces, footprints, own) {
  const index = new Map(), v = [], roof = [], wall = [], creases = new Map();
  const vertex = (p) => { const q = p.map((x) => Math.round(x * 10)), k = q.join(); if (!index.has(k)) { index.set(k, v.length / 3); v.push(...q); } return index.get(k); };
  for (const [kind, rings] of surfaces) {
    const n = [0, 0, 0], r = rings[0];
    r.forEach((a, i) => { const b = r[(i + 1) % r.length]; for (let k = 0; k < 3; k++) n[k] += (a[(k + 1) % 3] - b[(k + 1) % 3]) * (a[(k + 2) % 3] + b[(k + 2) % 3]); });
    const l = Math.hypot(...n) || 1, drop = n.map(Math.abs).indexOf(Math.max(...n.map(Math.abs))), points = [], holes = [];
    rings.forEach((q, i) => { if (i) holes.push(points.length); points.push(...q); });
    const ids = points.map(vertex);
    (kind === 'Roof' ? roof : wall).push(...earcut(points.flatMap((p) => p.filter((_, k) => k !== drop)), holes).map((i) => ids[i]));
    for (const q of rings) q.forEach((p, i) => { const e = [vertex(p), vertex(q[(i + 1) % q.length])].sort((a, b) => a - b); if (e[0] !== e[1]) { const k = e.join(); creases.set(k, [...(creases.get(k) ?? []), n.map((x) => x / l)]); } });
  }
  // Edges only where the surface really bends, otherwise round walls get stripes.
  const edges = [...creases].filter(([, n]) => n.length < 2 || Math.abs(n[0][0] * n[1][0] + n[0][1] * n[1][1] + n[0][2] * n[1][2]) < 0.94).flatMap(([k]) => k.split(',').map(Number));
  const rings = footprints.map((r) => r.map((p) => p.map((x) => Math.round(x * 10) / 10))), centre = middle(rings.flat());
  buildings.push({ ...(own ? { own: 1 } : {}), ...(own && canOpen(rings) ? { open: 1 } : {}), zone: own ? zones.find(([r]) => inside(centre, r))?.[1] : undefined, rings, v, roof, wall, edges });
}

for (const file of process.argv.slice(2)) for (const [xml] of readFileSync(file, 'utf8').matchAll(/<bldg:Building gml:id=[\s\S]*?<\/bldg:Building>/g)) {
  const corner = xml.match(/<gml:lowerCorner>([\d.]+) ([\d.]+)/);
  const near = corner && local(lonLat(Number(corner[1]), Number(corner[2])));
  if (!near || (!inside(near, zoo) && toEdge(near, zoo) > MARGIN + 60)) continue;
  const surfaces = [...xml.matchAll(/<bldg:(Roof|Wall|Ground|OuterCeiling|Closure)Surface[\s\S]*?<\/bldg:\1Surface>/g)].flatMap(([s, kind]) => [...s.matchAll(/<gml:Polygon[\s\S]*?<\/gml:Polygon>/g)].map(([g]) => [kind,
    [...g.matchAll(/<gml:LinearRing[\s\S]*?<\/gml:LinearRing>/g)].map(([r]) => { const n = [...r.matchAll(/<gml:pos(?:List)?[^>]*>([^<]*)/g)].flatMap((m) => m[1].trim().split(/\s+/).map(Number)); return Array.from({ length: n.length / 3 - 1 }, (_, i) => n.slice(i * 3, i * 3 + 3)); }).filter((r) => r.length > 2)]));
  const ground = surfaces.filter(([k, r]) => k === 'Ground' && r.length);
  if (!ground.length) continue;
  // Every building stands on level ground here, the map has no terrain.
  const base = Math.min(...ground.flatMap(([, r]) => r[0].map((p) => p[2])));
  const metres = ([x, y, z]) => [...local(lonLat(x, y)), z - base];
  // Bridges are in there too, as slabs of one metre.
  if (Math.max(...surfaces.flatMap(([, r]) => r.flat().map((p) => p[2]))) - base < 1.5) continue;
  const footprints = ground.map(([, r]) => r[0].map(metres).map((p) => p.slice(0, 2))), c = middle(footprints.flat());
  const own = inside(c, zoo);
  if (own || toEdge(c, zoo) < MARGIN) add(surfaces.filter(([k, r]) => k !== 'Ground' && r.length).map(([k, r]) => [k, r.map((q) => q.map(metres))]), footprints, own);
}
const official = buildings.length;
// Small buildings that are only in OSM. Aviaries and houses with animals stay flat, as nothing is known about them.
for (const f of map.areas.features) {
  if (f.properties.kind !== 'building' || f.properties.animals) continue;
  const ring = f.geometry.coordinates[0].slice(0, -1).map(local), c = middle(ring);
  const probes = [c, ...ring.map((p) => [(p[0] + c[0]) / 2, (p[1] + c[1]) / 2])];
  if (probes.filter((p) => buildings.slice(0, official).some((b) => within(p, b.rings))).length > probes.length * 0.3) continue;
  add([['Roof', [ring.map((p) => [...p, LOW])]], ...ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return ['Wall', [[[...a, 0], [...b, 0], [...b, LOW], [...a, LOW]]]]; })], [ring], true);
}
const total = buildings.length;
// Small annexes touching a house that opens belong to it, otherwise they would hide what is inside. Only direct neighbours, no chains.
const surface = (rings) => rings.reduce((t, r) => t + Math.abs(r.reduce((q, a, i) => { const b = r[(i + 1) % r.length]; return q + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2, 0);
const gap = (a, b) => Math.min(...a.rings.flatMap((r) => b.rings.flatMap((q) => [...r.map((p) => toEdge(p, q)), ...q.map((p) => toEdge(p, r))])));
const hosts = buildings.filter((b) => b.open).map((b) => ({ b, size: surface(b.rings), rings: b.rings }));
for (const a of buildings.filter((x) => x.own && !x.open)) {
  const size = surface(a.rings), host = hosts.find((h) => size < Math.min(300, h.size / 2) && gap(a, h) < 0.5)?.b;
  if (!host) continue;
  const shift = host.v.length / 3;
  host.rings = [...host.rings, ...a.rings];
  host.v = [...host.v, ...a.v];
  for (const k of ['roof', 'wall', 'edges']) host[k] = [...host[k], ...a[k].map((i) => i + shift)];
  buildings.splice(buildings.indexOf(a), 1);
  console.log(`annex of ${Math.round(size)} m² joins a house of ${Math.round(surface(host.rings) - size)} m² (${host.zone ?? 'no zone'})`);
}
const head = { hint: 'Erzeugt von scripts/buildings.mjs. v in Dezimetern ab origin (Ost, Nord, Höhe), Dreiecke und Kanten als Nummern der Ecken. Gebäudemodelle: © GeoSN, dl-de/by-2-0, Daten geändert. Kleine Bauten ohne Modell: © OpenStreetMap-Mitwirkende, ODbL.', origin: ORIGIN };
writeFileSync(new URL('../data/buildings.json', import.meta.url), `${JSON.stringify(head).slice(0, -1)},"buildings":[\n${buildings.map((b) => JSON.stringify(b)).join(',\n')}\n]}\n`);
console.log(`${official} official buildings, ${total - official} from OSM only, ${buildings.length} after joining annexes, ${buildings.filter((b) => b.open).length} to walk into, ${buildings.reduce((s, b) => s + (b.roof.length + b.wall.length) / 3, 0)} triangles`);
