// Shared by everything that writes data/animals.json and data/facilities.json.
import { rename, writeFile } from 'node:fs/promises';
import { haversine, inRing, projectPoint } from '../../src/lib/geo.ts';
import { GONDWANALAND, ENTRANCE, walkable, nearestEdge } from './graph.mjs';
import { point } from './osm.mjs';

export const ANIMALS = new URL('../../data/animals.json', import.meta.url);
export const FACILITIES = new URL('../../data/facilities.json', import.meta.url);
/** Sentences that only hold while nobody has set the place by hand. */
export const NEIGHBOUR_HINT = 'Standort nur ungefähr, aus der Nachbarschaft im Zooplan abgeleitet.';
export const HALL = 'In der Halle Gondwanaland.';
export const HALL_SPOT_HINT = 'Platz in der Halle nur ungefähr.';

/** One point per line, so that changes stay readable in a diff. */
export async function writeOut(file, entries) {
  const list = (l) => (l.length ? `[\n${l.map((s) => `   ${JSON.stringify(s)}`).join(',\n')}\n  ]` : '[]');
  const row = (t) => ` {\n${Object.entries(t).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? list(v) : JSON.stringify(v)}`).join(',\n')}\n }`;
  // Write next to it first: an abort must not leave the hand-maintained file half written.
  const temporary = new URL(`${file.href}.new`);
  const kind = file === ANIMALS ? 'animals' : 'facilities';
  await writeFile(temporary, `{\n"${kind}": [\n${entries.map(row).join(',\n')}\n]\n}\n`);
  await rename(temporary, file);
}

/**
 * Paths where viewpoints may lie: open and reachable from the entrance. Whatever lies in Gondwanaland
 * belongs to a path inside the hall, everything else to one outside, or the route would lead behind the wall.
 */
export function pathfinder(osm, graph) {
  const hall = osm.way.get(GONDWANALAND).nodes.map((n) => point(osm, n));
  const inHall = (p) => inRing(p, hall);
  const reachableVertices = walkable(graph, ENTRANCE);
  const isOpen = (k) => !k.blocked && reachableVertices.has(k.from) && reachableVertices.has(k.to);
  const outdoors = (k) => isOpen(k) && !k.geometry.some(inHall);
  const indoors = (k) => isOpen(k) && k.geometry.every(inHall);
  // Paths reachable without stairs go first: otherwise a path on top of a building seems to be the nearest.
  const stepless = walkable({ edges: graph.edges.filter((k) => !k.stairs) }, ENTRANCE);
  const snapToPath = (p, indoor = inHall(p)) => nearestEdge(graph, p, indoor ? indoors : outdoors);
  const nearest = (p, indoor = inHall(p)) => {
    const b = nearestEdge(graph, p, (k) => (indoor ? indoors : outdoors)(k) && !k.stairs && stepless.has(k.from) && stepless.has(k.to));
    return b.offset <= 30 ? b : snapToPath(p, indoor);
  };
  return { outdoors, nearest, snapToPath, indoor: inHall };
}

/** With 60 m of leeway: Kongresshalle, Palmensaal and Zooshop lie at the edge of the OSM area or just outside. */
export const inZoo = (p, boundary) => inRing(p, boundary) || boundary.some((q, i) => i && projectPoint(p, boundary[i - 1], q).offset <= 60);

const asPoint = (p, rest) => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), ...rest });

/** Room for an additional viewpoint: as close to p as possible, but not on an existing one, or it would be dropped as a duplicate. */
function freeSpot(p, others, paths) {
  for (let r = 0; r <= 60; r += 4) for (let i = 0; i < (r ? 8 : 1); i++) {
    const w = (i * Math.PI) / 4, q = paths.snapToPath([p[0] + (r * Math.sin(w)) / 69450, p[1] + (r * Math.cos(w)) / 111195], paths.indoor(p)).point;
    if (others.every((a) => haversine(q, [a.lon, a.lat]) >= 4)) return q;
  }
  throw new Error('Hier ist kein Platz für einen weiteren Sichtpunkt. Bitte die Karte verschieben.');
}

/**
 * Change from the edit mode. a: { id, places?, viewpoints?, verified?, back? }
 * Points are { lat, lon, verified, hand?, fresh?, suggestion? }; fresh = just moved, added = created with "+ Sichtpunkt".
 */
export function applyChange(t, a, { boundary, paths }) {
  const check = (l) => {
    if (!Array.isArray(l) || l.length > 20) throw new Error('Ungültige Punktliste');
    for (const s of l) {
      if (!Number.isFinite(s?.lat) || !Number.isFinite(s?.lon)) throw new Error('Ungültige Koordinate');
      if (!inZoo([s.lon, s.lat], boundary)) throw new Error('Der Punkt liegt außerhalb des Zoos');
    }
    return l;
  };
  const done = (s, p = [s.lon, s.lat]) => asPoint(p, { verified: !s.fresh && s.verified === true, ...((s.fresh || s.hand) && { hand: true }) });
  const { places, viewpoints, ...head } = t;
  const withPoints = (h, o, s) => ({ ...head, hint: h, ...(o?.length && { places: o }), viewpoints: s });
  if (a.back) {
    const { hint, places: o, viewpoints: s } = a.back;
    if (typeof hint !== 'string') throw new Error('Ungültiger Hinweis');
    return withPoints(hint, o && check(o).map((x) => done(x)), check(s).map((x) => done(x)));
  }
  let o = a.places ? check(a.places).map((s) => done(s)) : places;
  let s = viewpoints;
  if (a.viewpoints) {
    if (!a.viewpoints.length) throw new Error('Mindestens ein Sichtpunkt muss bleiben');
    // Moved points snap to the nearest open path, otherwise there would be no route to them.
    s = check(a.viewpoints).map((x) => {
      const p = [x.lon, x.lat];
      return done(x, x.added ? freeSpot(p, a.viewpoints.filter((y) => y !== x), paths) : x.fresh ? (x.suggestion ? paths.nearest(p, t.hint.includes(HALL) || undefined) : paths.snapToPath(p)).point : p);
    }).filter((x, i, l) => l.findIndex((y) => haversine([x.lon, x.lat], [y.lon, y.lat]) < 1) === i);
  }
  if (typeof a.verified === 'boolean') [o, s] = [o, s].map((l) => l?.map((x) => ({ ...x, verified: a.verified })));
  const hint = [NEIGHBOUR_HINT, HALL_SPOT_HINT].reduce((h, sentence) => h.replace(sentence, ''), t.hint).replace(/\s+/g, ' ').trim();
  return withPoints(hint, o, s);
}
