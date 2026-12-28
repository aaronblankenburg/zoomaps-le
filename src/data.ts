import facilitiesJson from '../data/facilities.json';
import graphJson from '../data/graph.json';
import mapJson from '../data/map.json';
import animalsJson from '../data/animals.json';
import type { FeatureCollection, Polygon } from 'geojson';
import type { Point } from './lib/geo.ts';
import type { Graph } from './lib/route.ts';
import { t, tHint } from './language.ts';
import { KINDS } from './zones.ts';

export interface Place {
  id: string;
  name: string;
  zone: string;
  hint: string;
  /** Kind of facility, absent for animals. */
  kind?: string;
  approximate?: boolean;
  /** Wheelchair accessible according to the zoo map. */
  wheelchair?: boolean;
  /** Icon of the kind for facilities; animals have their own. */
  icon?: string;
  points: { point: Point; verified: boolean }[];
}
interface Spot { lat: number; lon: number; verified: boolean }
interface Entry { id: string; name: string; hint: string; viewpoints: Spot[] }
interface Animal extends Entry { zone: string; status: string }
interface Facility extends Entry { kind: string; places: Spot[] }

const { meta, ...network } = graphJson as unknown as Graph & { meta: { entranceId: string; exit: string; shopExit: Point; osm_as_of: string } };
export const graph: Graph = network;
export const asOf = meta.osm_as_of.slice(0, 10).split('-').reverse().join('.');
export const map = mapJson as unknown as {
  boundary: Point[]; areas: FeatureCollection; points: FeatureCollection; paths: FeatureCollection;
};

/** Outline of Gondwanaland. */
export const hall = (map.areas.features.find((f) => f.properties?.animals?.includes('gondwanaland'))!.geometry as Polygon).coordinates[0] as Point[];

const animals = animalsJson.animals as Animal[];
const gate = (id: string, name: string, point: Point): Place =>
  ({ id, name: t(name), zone: 'Eingang und Ausgang', hint: '', points: [{ point, verified: true }] });

const facilities = facilitiesJson.facilities as Facility[];
export const facilityMap: FeatureCollection = {
  type: 'FeatureCollection',
  features: facilities.flatMap((e) => e.places.map((o) => ({
    type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [o.lon, o.lat] },
    properties: { animals: [e.id], name: t(e.name), kind: e.kind, group: KINDS[e.kind].zone },
  }))),
};
const details = (e: Entry) => ({
  id: e.id, name: t(e.name), hint: tHint(e.hint), points: pointsOf(e),
  approximate: e.hint.includes('nur ungefähr'), wheelchair: e.hint.includes('Rollstuhlgerecht'),
});
const pointsOf = (t: Entry) => t.viewpoints.map((s) => ({ point: [s.lon, s.lat] as Point, verified: s.verified }));
/** Ids of the entrance and the exits. */
export const GATES = ['main-entrance', 'exit', 'shop-exit'];
/** As a target this is all toilets at once: the route ends at the nearest. */
export const NEAREST_WC = 'nearest-toilet';

export const places: Place[] = [
  gate('main-entrance', 'Eingang', graph.vertices[meta.entranceId]),
  gate('exit', 'Ausgang Spät', graph.vertices[meta.exit]),
  // A place of its own: tours end at the turnstile, because the opening hours of the shop are not known.
  gate('shop-exit', 'Ausgang Zooshop', meta.shopExit),
  ...animals.map((e) => ({ ...details(e), zone: e.zone })),
  { id: NEAREST_WC, name: t('Nächste Toilette'), kind: 'wc', zone: KINDS.wc.zone, hint: '', icon: KINDS.wc.icon, points: facilities.filter((e) => e.kind === 'wc').flatMap(pointsOf) },
  ...facilities.map((e) => ({ ...details(e), kind: e.kind, zone: KINDS[e.kind].zone, icon: KINDS[e.kind].icon })),
];
/** With a wheelchair, "nearest toilet" only counts those marked accessible on the zoo map. */
export const wheelchairWc = places.filter((o) => o.kind === 'wc' && o.wheelchair).flatMap((o) => o.points);

/** Where an entry sits on the map, for signs. Not for routes: those end at the viewpoint. */
export function mapPosition(id: string): Point | null {
  const e = facilities.find((x) => x.id === id);
  if (e) return [e.places[0].lon, e.places[0].lat];
  const matches = (f: { properties: unknown }) => (f.properties as { animals?: string[] }).animals?.includes(id);
  const p = map.points.features.find(matches)?.geometry;
  if (p?.type === 'Point') return p.coordinates as Point;
  const f = map.areas.features.find(matches)?.geometry;
  if (f?.type === 'Polygon') {
    const centre = (i: number) => { const w = f.coordinates[0].map((q) => q[i]); return (Math.min(...w) + Math.max(...w)) / 2; };
    return [centre(0), centre(1)];
  }
  return places.find((o) => o.id === id)?.points[0]?.point ?? null;
}
