import einrichtungenJson from '../data/einrichtungen.json';
import graphJson from '../data/graph.json';
import karteJson from '../data/karte.json';
import tiereJson from '../data/tiere.json';
import type { FeatureCollection } from 'geojson';
import type { Punkt } from './lib/geo.ts';
import type { Graph } from './lib/route.ts';
import { t, tHinweis } from './sprache.ts';
import { ARTEN } from './welten.ts';

export interface Ort {
  id: string;
  name: string;
  bereich: string;
  hinweis: string;
  /** Art der Einrichtung, fehlt bei Tieren. */
  art?: string;
  /** Liegt in der Halle Gondwanaland, die Route endet am Eingang. */
  halle?: boolean;
  ungefaehr?: boolean;
  /** Laut Zooplan rollstuhlgerecht. */
  rollstuhl?: boolean;
  /** Zeichen der Art bei Einrichtungen, Tiere haben ihre eigenen. */
  zeichen?: string;
  punkte: { punkt: Punkt; geprueft: boolean }[];
}
interface Stelle { lat: number; lon: number; geprueft: boolean }
interface Eintrag { id: string; name: string; hinweis: string; ziel?: string; sichtpunkte: Stelle[] }
interface Tier extends Eintrag { bereich: string; status: string }
interface Einrichtung extends Eintrag { art: string; orte: Stelle[] }

const { meta, ...netz } = graphJson as unknown as Graph & { meta: { eingang: string; ausgang: string; osm_stand: string } };
export const graph: Graph = netz;
export const stand = meta.osm_stand.slice(0, 10).split('-').reverse().join('.');
export const karte = karteJson as unknown as {
  grenze: Punkt[]; flaechen: FeatureCollection; punkte: FeatureCollection; wege: FeatureCollection;
};

const tiere = tiereJson.tiere as Tier[];
const nachId = new Map(tiere.map((t) => [t.id, t]));
const tor = (id: string, name: string, knoten: string): Ort =>
  ({ id, name: t(name), bereich: 'Eingang und Ausgang', hinweis: '', punkte: [{ punkt: graph.knoten[knoten], geprueft: true }] });

const einrichtungen = einrichtungenJson.einrichtungen as Einrichtung[];
export const einrichtungsKarte: FeatureCollection = {
  type: 'FeatureCollection',
  features: einrichtungen.flatMap((e) => e.orte.map((o) => ({
    type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [o.lon, o.lat] },
    properties: { tiere: [e.id], name: t(e.name), art: e.art, gruppe: ARTEN[e.art].bereich },
  }))),
};
const angaben = (e: Eintrag) => ({
  id: e.id, name: t(e.name), hinweis: tHinweis(e.hinweis), punkte: punkteVon(e), halle: !!e.ziel,
  ungefaehr: e.hinweis.includes('nur ungefähr'), rollstuhl: e.hinweis.includes('Rollstuhlgerecht'),
});
const punkteVon = (t: Eintrag) => (t.ziel ? nachId.get(t.ziel)! : t).sichtpunkte.map((s) => ({ punkt: [s.lon, s.lat] as Punkt, geprueft: s.geprueft }));
/** Als Ziel alle Toiletten zugleich: die Route endet an der nächsten. Die Halle bleibt außen vor, dort zählt nur der Eingang. */
export const NAECHSTE_WC = 'naechste-toilette';

export const orte: Ort[] = [
  tor('haupteingang', 'Haupteingang', meta.eingang),
  tor('ausgang', 'Ausgang', meta.ausgang),
  ...tiere.map((e) => ({ ...angaben(e), bereich: e.bereich })),
  { id: NAECHSTE_WC, name: t('Nächste Toilette'), art: 'wc', bereich: ARTEN.wc.bereich, hinweis: '', zeichen: ARTEN.wc.zeichen, punkte: einrichtungen.filter((e) => e.art === 'wc' && !e.ziel).flatMap(punkteVon) },
  ...einrichtungen.map((e) => ({ ...angaben(e), art: e.art, bereich: ARTEN[e.art].bereich, zeichen: ARTEN[e.art].zeichen })),
];
/** Mit Rollstuhl zählen für „Nächste Toilette“ nur die im Zooplan so gekennzeichneten. */
export const rollstuhlWc = orte.filter((o) => o.art === 'wc' && o.rollstuhl && !o.halle).flatMap((o) => o.punkte);

/** Platz eines Eintrags auf der Karte, für Schilder. Nicht für Routen: die enden am Sichtpunkt. */
export function kartenort(id: string): Punkt | null {
  const e = einrichtungen.find((x) => x.id === id);
  if (e) return [e.orte[0].lon, e.orte[0].lat];
  const passt = (f: { properties: unknown }) => (f.properties as { tiere?: string[] }).tiere?.includes(id);
  const p = karte.punkte.features.find(passt)?.geometry;
  if (p?.type === 'Point') return p.coordinates as Punkt;
  const f = karte.flaechen.features.find(passt)?.geometry;
  if (f?.type === 'Polygon') {
    const mitte = (i: number) => { const w = f.coordinates[0].map((q) => q[i]); return (Math.min(...w) + Math.max(...w)) / 2; };
    return [mitte(0), mitte(1)];
  }
  return orte.find((o) => o.id === id)?.punkte[0]?.punkt ?? null;
}
