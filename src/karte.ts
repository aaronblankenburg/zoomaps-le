import { LngLatBounds, Map as Karte, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection } from 'geojson';
import { karte as daten } from './daten.ts';
import type { Punkt } from './lib/geo.ts';
import { kreis, type Position } from './lib/standort.ts';

// Der Quellenhinweis steht fest im HTML, damit er auch ohne Karte sichtbar bleibt.
setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const leer: FeatureCollection = { type: 'FeatureCollection', features: [] };
const linie = (c: Punkt[]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
const quelle = (data: FeatureCollection | Feature) => ({ type: 'geojson' as const, data });
const breite = (a: number, b: number) => ['interpolate', ['exponential', 2], ['zoom'], 15, a, 20, b] as never;

// Ohne "glyphs" zeichnet MapLibre Beschriftungen mit den Schriften des Geräts.
const stil: StyleSpecification = {
  version: 8,
  sources: {
    grenze: quelle({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [daten.grenze] } }),
    flaechen: quelle(daten.flaechen), wege: quelle(daten.wege), punkte: quelle(daten.punkte),
    zubringer: quelle(leer), route: quelle(leer), genauigkeit: quelle(leer),
  },
  layers: [
    { id: 'grund', type: 'background', paint: { 'background-color': '#dfe3dc' } },
    { id: 'gelaende', type: 'fill', source: 'grenze', paint: { 'fill-color': '#f3f4ec' } },
    { id: 'gehege', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'gehege'], paint: { 'fill-color': '#cfe0b4', 'fill-outline-color': '#7f9a5a' } },
    { id: 'wasser', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'wasser'], paint: { 'fill-color': '#a9cfe6' } },
    { id: 'baustelle', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'baustelle'], paint: { 'fill-color': '#f2d08c' } },
    { id: 'gebaeude', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'gebaeude'], paint: { 'fill-color': '#cbc5bd', 'fill-outline-color': '#8f887e' } },
    { id: 'platz', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'platz'], paint: { 'fill-color': '#fff', 'fill-outline-color': '#8b8f86' } },
    { id: 'weg-rand', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#8b8f86', 'line-width': breite(2.6, 26) } },
    { id: 'weg', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': breite(1.6, 22) } },
    { id: 'treppe', type: 'line', source: 'wege', filter: ['get', 'treppe'], paint: { 'line-color': '#55594f', 'line-width': breite(1.6, 22), 'line-dasharray': [0.15, 0.15] } },
    { id: 'genauigkeit', type: 'fill', source: 'genauigkeit', paint: { 'fill-color': '#1259c3', 'fill-opacity': 0.18, 'fill-outline-color': '#1259c3' } },
    { id: 'route-rand', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 11 } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#b8005c', 'line-width': 6.5 } },
    { id: 'zubringer', type: 'line', source: 'zubringer', paint: { 'line-color': '#b8005c', 'line-width': 3, 'line-dasharray': [1, 1.5] } },
    { id: 'wc', type: 'symbol', source: 'punkte', minzoom: 16, filter: ['==', ['get', 'art'], 'wc'],
      layout: { 'text-field': 'WC', 'text-font': ['sans-serif'], 'text-size': 12 }, paint: { 'text-color': '#0b4a6f', 'text-halo-color': '#fff', 'text-halo-width': 2 } },
    ...(['flaechen', 'punkte'] as const).map((source) => ({
      id: `namen-${source}`, type: 'symbol' as const, source, filter: ['has', 'name'] as never,
      layout: { 'text-field': ['get', 'name'] as never, 'text-font': ['sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 15] as never, 'text-max-width': 7, 'text-padding': 4 },
      paint: { 'text-color': '#24331a', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
    })),
  ],
};

function marke(klasse: string): HTMLElement {
  const e = document.createElement('div');
  e.className = `marke ${klasse}`;
  return e;
}

export class Kartenansicht {
  private map: Karte;
  private bereit: Promise<unknown>;
  private marken = { start: new Marker({ element: marke('start') }), ziel: new Marker({ element: marke('ziel'), anchor: 'bottom' }), ich: new Marker({ element: marke('ich') }) };
  private grenzen: LngLatBounds;

  constructor(behaelter: HTMLElement) {
    this.grenzen = daten.grenze.reduce((b, p) => b.extend(p), new LngLatBounds());
    const [w, s, o, n] = this.grenzen.toArray().flat();
    this.map = new Karte({
      container: behaelter, style: stil, bounds: this.grenzen, fitBoundsOptions: { padding: 12 },
      maxBounds: [[w - 0.006, s - 0.004], [o + 0.006, n + 0.004]], minZoom: 13, maxZoom: 20.5,
      attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      locale: { 'Map.Title': 'Karte des Zoogeländes' },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.bereit = new Promise((ok) => this.map.once('load', ok));
  }

  private async setze(id: string, d: FeatureCollection | Feature) {
    await this.bereit;
    (this.map.getSource(id) as GeoJSONSource).setData(d);
  }
  private setzeMarke(m: Marker, p: Punkt | null) { if (p) m.setLngLat(p).addTo(this.map); else m.remove(); }

  /** start/ziel: Marker; zubringer: gestrichelte Strecken neben dem Weg. */
  zeige(route: Punkt[] | null, start: Punkt | null, ziel: Punkt | null, zubringer: [Punkt, Punkt][] = []) {
    void this.setze('route', route && route.length > 1 ? linie(route) : leer);
    void this.setze('zubringer', { type: 'FeatureCollection', features: zubringer.map(linie) });
    this.setzeMarke(this.marken.start, start);
    this.setzeMarke(this.marken.ziel, ziel);
  }
  zeigePosition(p: Position | null) {
    void this.setze('genauigkeit', p ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [kreis(p.punkt, p.genauigkeit)] } } : leer);
    this.setzeMarke(this.marken.ich, p?.punkt ?? null);
  }
  passeEin(punkte: Punkt[]) {
    const b = punkte.length ? punkte.reduce((x, p) => x.extend(p), new LngLatBounds()) : this.grenzen;
    const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Erst nach dem Layout: das Bedienfeld kann gerade seine Höhe geändert haben.
    requestAnimationFrame(() => { this.map.resize(); this.map.fitBounds(b, { padding: punkte.length ? { top: 105, bottom: 40, left: 40, right: 40 } : 12, maxZoom: 18.5, animate: !ruhig, duration: 600 }); });
  }
}
