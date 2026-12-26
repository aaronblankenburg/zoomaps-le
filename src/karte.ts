import { LngLatBounds, Map as Karte, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection } from 'geojson';
import { karte as daten } from './daten.ts';
import type { Punkt } from './lib/geo.ts';
import { kreis, type Position } from './lib/standort.ts';
import { WELTEN, ZEICHEN } from './welten.ts';

// Der Quellenhinweis steht fest im HTML, damit er auch ohne Karte sichtbar bleibt.
setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const leer: FeatureCollection = { type: 'FeatureCollection', features: [] };
const linie = (c: Punkt[]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
const quelle = (data: FeatureCollection | Feature) => ({ type: 'geojson' as const, data });
const breite = (a: number, b: number) => ['interpolate', ['exponential', 2], ['zoom'], 15, a, 20, b] as never;

const welt = (ton: 'hell' | 'satt', sonst: string) => ['match', ['get', 'bereich'], ...Object.entries(WELTEN).flatMap(([k, v]) => [k, v[ton]]), sonst] as never;

const bilder = new Map<string, ImageData>();
for (const { features } of [daten.flaechen, daten.punkte]) for (const { properties: p } of features) {
  if (!p?.tiere) continue;
  // Bei mehreren Tieren zeigt das Abzeichen das erste, für das es ein Zeichen gibt.
  const id = (p.tiere as string[]).find((t) => ZEICHEN[t]);
  p.bild = id ?? `punkt-${p.bereich}`;
  if (!bilder.has(p.bild)) bilder.set(p.bild, abzeichen(id && ZEICHEN[id], WELTEN[p.bereich].satt));
}

// Ohne "glyphs" zeichnet MapLibre Beschriftungen mit den Schriften des Geräts.
const stil: StyleSpecification = {
  version: 8,
  sources: {
    grenze: quelle({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [daten.grenze] } }),
    flaechen: quelle(daten.flaechen), wege: quelle(daten.wege), punkte: quelle(daten.punkte),
    zubringer: quelle(leer), route: quelle(leer), genauigkeit: quelle(leer),
  },
  layers: [
    { id: 'grund', type: 'background', paint: { 'background-color': '#e3d3b0' } },
    { id: 'gelaende', type: 'fill', source: 'grenze', paint: { 'fill-color': '#f7ecd2' } },
    { id: 'gehege', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'gehege'], paint: { 'fill-color': welt('hell', '#e3dbb4') } },
    { id: 'gehege-rand', type: 'line', source: 'flaechen', filter: ['==', ['get', 'art'], 'gehege'], paint: { 'line-color': welt('satt', '#a3966a'), 'line-width': 1.2, 'line-opacity': 0.75 } },
    { id: 'wasser', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'wasser'], paint: { 'fill-color': '#7fbfe0', 'fill-outline-color': '#3f8db5' } },
    { id: 'baustelle', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'baustelle'], paint: { 'fill-color': '#d9cdb8' } },
    { id: 'baustelle-rand', type: 'line', source: 'flaechen', filter: ['==', ['get', 'art'], 'baustelle'], paint: { 'line-color': '#c65a00', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
    { id: 'gebaeude', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'gebaeude'], paint: { 'fill-color': welt('hell', '#cdbda6'), 'fill-outline-color': '#806a50' } },
    { id: 'platz', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'platz'], paint: { 'fill-color': '#fffdf7', 'fill-outline-color': '#a58d6c' } },
    { id: 'weg-rand', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#a58d6c', 'line-width': breite(3.2, 28) } },
    { id: 'weg', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffdf7', 'line-width': breite(2, 23) } },
    { id: 'treppe', type: 'line', source: 'wege', filter: ['get', 'treppe'], paint: { 'line-color': '#6b5538', 'line-width': breite(2, 23), 'line-dasharray': [0.15, 0.15] } },
    { id: 'wc', type: 'symbol', source: 'punkte', minzoom: 16, filter: ['==', ['get', 'art'], 'wc'],
      layout: { 'text-field': 'WC', 'text-font': ['sans-serif'], 'text-size': 12 }, paint: { 'text-color': '#0b4a6f', 'text-halo-color': '#fff', 'text-halo-width': 2 } },
    // Die Plätze in Gondwanaland erst beim Heranzoomen, in der Übersicht steht dort die Halle.
    ...([['tiere-halle', 'punkte', ['has', 'halle'], 16.5], ['tiere-punkte', 'punkte', ['all', ['has', 'tiere'], ['!', ['has', 'halle']]], 0], ['tiere-flaechen', 'flaechen', ['has', 'tiere'], 0]] as const).map(([id, source, filter, minzoom]) => ({
      id, type: 'symbol' as const, source, minzoom, filter: filter as never,
      layout: {
        'icon-image': ['get', 'bild'] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 1] as never, 'icon-padding': 0,
        'text-field': ['get', 'name'] as never, 'text-font': ['sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 15] as never,
        'text-anchor': 'top' as const, 'text-offset': ['interpolate', ['linear'], ['zoom'], 15, ['literal', [0, 0.95]], 18, ['literal', [0, 1.2]]] as never,
        'text-max-width': 7, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#2c1b0d', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.8 },
    })),
    { id: 'genauigkeit', type: 'fill', source: 'genauigkeit', paint: { 'fill-color': '#1259c3', 'fill-opacity': 0.18, 'fill-outline-color': '#1259c3' } },
    { id: 'route-rand', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffdf7', 'line-width': 13 } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#00572d', 'line-width': 9 } },
    { id: 'route-punkte', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 3.2, 'line-dasharray': [0, 3.4] } },
    { id: 'zubringer', type: 'line', source: 'zubringer', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#00572d', 'line-width': 4, 'line-dasharray': [0, 2] } },
  ],
};

/** Rundes Abzeichen in der Farbe der Themenwelt mit dem Emoji des Geräts, sonst ein kleiner Farbpunkt. */
function abzeichen(zeichen: string | undefined, farbe: string): ImageData {
  const g = zeichen ? 84 : 36, c = document.createElement('canvas');
  c.width = c.height = g;
  const x = c.getContext('2d')!;
  x.beginPath();
  x.arc(g / 2, g / 2, g / 2 - 4, 0, 2 * Math.PI);
  x.fillStyle = zeichen ? '#fffaf0' : farbe;
  x.fill();
  x.lineWidth = 6;
  x.strokeStyle = zeichen ? farbe : '#fffaf0';
  x.stroke();
  if (zeichen) {
    x.font = '46px sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = '#000';
    x.fillText(zeichen, g / 2, g / 2 + 3);
  }
  return x.getImageData(0, 0, g, g);
}

function marke(klasse: string): HTMLElement {
  const e = document.createElement('div');
  e.className = `marke ${klasse}`;
  return e;
}

export class Kartenansicht {
  readonly map: Karte;
  private bereit: Promise<unknown>;
  private marken = { start: new Marker({ element: marke('start') }), ziel: new Marker({ element: marke('ziel'), anchor: 'bottom' }), ich: new Marker({ element: marke('ich') }) };
  private grenzen: LngLatBounds;

  constructor(behaelter: HTMLElement, beiTier: (ids: string[]) => void) {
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
    this.map.once('style.load', () => { for (const [id, bild] of bilder) this.map.addImage(id, bild, { pixelRatio: 2 }); });
    const ebenen = ['tiere-halle', 'tiere-punkte', 'tiere-flaechen'];
    this.map.on('click', ebenen, (e) => {
      // Je nach MapLibre-Version kommen Listen als Array oder als JSON-Text zurück.
      const t = e.features?.[0]?.properties.tiere as string[] | string | undefined;
      if (t) beiTier(typeof t === 'string' ? JSON.parse(t) as string[] : t);
    });
    this.map.on('mouseenter', ebenen, () => { this.map.getCanvas().style.cursor = 'pointer'; });
    this.map.on('mouseleave', ebenen, () => { this.map.getCanvas().style.cursor = ''; });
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
