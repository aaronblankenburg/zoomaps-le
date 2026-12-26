import einrichtungenJson from '../data/einrichtungen.json';
import graphJson from '../data/graph.json';
import karteJson from '../data/karte.json';
import tiereJson from '../data/tiere.json';
import type { FeatureCollection, Polygon } from 'geojson';
import type { Punkt } from './lib/geo.ts';
import type { Graph } from './lib/route.ts';
import { ARTEN } from './welten.ts';

export interface Ort {
  id: string;
  name: string;
  bereich: string;
  hinweis: string;
  /** Zeichen der Art bei Einrichtungen, Tiere haben ihre eigenen. */
  zeichen?: string;
  punkte: { punkt: Punkt; geprueft: boolean }[];
}
interface Stelle { lat: number; lon: number; geprueft: boolean }
interface Eintrag { id: string; name: string; hinweis: string; sichtpunkte: Stelle[] }
interface Tier extends Eintrag { bereich: string; status: string }
interface Einrichtung extends Eintrag { art: string; orte: Stelle[] }

const { meta, ...netz } = graphJson as unknown as Graph & { meta: { eingang: string; ausgang: string; osm_stand: string } };
export const graph: Graph = netz;
export const stand = meta.osm_stand.slice(0, 10).split('-').reverse().join('.');
export const karte = karteJson as unknown as {
  grenze: Punkt[]; flaechen: FeatureCollection; punkte: FeatureCollection; wege: FeatureCollection;
};

/** Umriss von Gondwanaland. */
export const halle = (karte.flaechen.features.find((f) => f.properties?.tiere?.includes('gondwanaland'))!.geometry as Polygon).coordinates[0] as Punkt[];

const tiere = tiereJson.tiere as Tier[];
const tor = (id: string, name: string, knoten: string): Ort =>
  ({ id, name, bereich: 'Eingang und Ausgang', hinweis: '', punkte: [{ punkt: graph.knoten[knoten], geprueft: true }] });

const einrichtungen = einrichtungenJson.einrichtungen as Einrichtung[];
export const einrichtungsKarte: FeatureCollection = {
  type: 'FeatureCollection',
  features: einrichtungen.flatMap((e) => e.orte.map((o) => ({
    type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [o.lon, o.lat] },
    properties: { tiere: [e.id], name: e.name, art: e.art, gruppe: ARTEN[e.art].bereich },
  }))),
};
const punkteVon = (t: Eintrag) => t.sichtpunkte.map((s) => ({ punkt: [s.lon, s.lat] as Punkt, geprueft: s.geprueft }));
/** Als Ziel alle Toiletten zugleich: die Route endet an der nächsten. */
export const NAECHSTE_WC = 'naechste-toilette';

export const orte: Ort[] = [
  tor('haupteingang', 'Haupteingang', meta.eingang),
  tor('ausgang', 'Ausgang', meta.ausgang),
  ...tiere.map((t) => ({
    id: t.id, name: t.name, bereich: t.bereich, hinweis: t.hinweis,
    punkte: punkteVon(t),
  })),
  { id: NAECHSTE_WC, name: 'Nächste Toilette', bereich: ARTEN.wc.bereich, hinweis: '', zeichen: ARTEN.wc.zeichen, punkte: einrichtungen.filter((e) => e.art === 'wc').flatMap(punkteVon) },
  ...einrichtungen.map((e) => ({ id: e.id, name: e.name, bereich: ARTEN[e.art].bereich, hinweis: e.hinweis, zeichen: ARTEN[e.art].zeichen, punkte: punkteVon(e) })),
];
