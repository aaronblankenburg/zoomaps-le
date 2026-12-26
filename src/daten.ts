import graphJson from '../data/graph.json';
import karteJson from '../data/karte.json';
import tiereJson from '../data/tiere.json';
import type { FeatureCollection } from 'geojson';
import type { Punkt } from './lib/geo.ts';
import type { Graph } from './lib/route.ts';

export interface Ort {
  id: string;
  name: string;
  bereich: string;
  hinweis: string;
  punkte: { punkt: Punkt; geprueft: boolean }[];
}
interface Tier {
  id: string; name: string; bereich: string; status: string; hinweis: string; ziel?: string;
  sichtpunkte: { lat: number; lon: number; geprueft: boolean }[];
}

const { meta, ...netz } = graphJson as unknown as Graph & { meta: { eingang: string; ausgang: string; osm_stand: string } };
export const graph: Graph = netz;
export const stand = meta.osm_stand.slice(0, 10).split('-').reverse().join('.');
export const karte = karteJson as unknown as {
  grenze: Punkt[]; flaechen: FeatureCollection; punkte: FeatureCollection; wege: FeatureCollection;
};

const tiere = tiereJson.tiere as Tier[];
const nachId = new Map(tiere.map((t) => [t.id, t]));
const tor = (id: string, name: string, knoten: string): Ort =>
  ({ id, name, bereich: 'Eingang und Ausgang', hinweis: '', punkte: [{ punkt: graph.knoten[knoten], geprueft: true }] });

export const orte: Ort[] = [
  tor('haupteingang', 'Haupteingang', meta.eingang),
  tor('ausgang', 'Ausgang', meta.ausgang),
  ...tiere.map((t) => ({
    id: t.id, name: t.name, bereich: t.bereich, hinweis: t.hinweis,
    punkte: (t.ziel ? nachId.get(t.ziel)! : t).sichtpunkte.map((s) => ({ punkt: [s.lon, s.lat] as Punkt, geprueft: s.geprueft })),
  })),
];
