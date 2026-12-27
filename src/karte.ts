import { LngLatBounds, Map as Karte, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, FeatureCollection } from 'geojson';
import { einrichtungsKarte, karte as daten, kartenort, orte } from './daten.ts';
import type { Punkt } from './lib/geo.ts';
import { kreis, type Position } from './lib/standort.ts';
import { englisch, t } from './sprache.ts';
import { BILDER } from './bilder.ts';
import { ARTEN, WELTEN, ZEICHEN } from './welten.ts';
import { drehung } from './lib/blick.ts';

// Der Quellenhinweis steht fest im HTML, damit er auch ohne Karte sichtbar bleibt.
setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const leer: FeatureCollection = { type: 'FeatureCollection', features: [] };
const linie = (c: Punkt[]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
const quelle = (data: FeatureCollection | Feature) => ({ type: 'geojson' as const, data });
const breite = (a: number, b: number) => ['interpolate', ['exponential', 2], ['zoom'], 15, a, 20, b] as never;

const welt = (ton: 'hell' | 'satt', sonst: string) => ['match', ['get', 'bereich'], ...Object.entries(WELTEN).flatMap(([k, v]) => [k, v[ton]]), sonst] as never;

// Vor der Karte laden, die Abzeichen werden daraus gezeichnet. Fehlt eines, bleibt der Farbpunkt.
const geladen = new Map(await Promise.all(Object.entries(BILDER).map(async ([id, quelle]): Promise<[string, HTMLImageElement | undefined]> => {
  const b = new Image();
  b.src = quelle;
  return [id, await b.decode().then(() => b, () => undefined)];
})));
const zeichenVon = (id: string) => geladen.get(id) ?? ZEICHEN[id];

const bilder = new Map<string, ImageData>();
for (const { features } of [daten.flaechen, daten.punkte]) for (const { properties: p } of features) {
  if (!p?.tiere) continue;
  if (englisch) p.name = (p.tiere as string[]).map((id) => orte.find((o) => o.id === id)?.name.replace(/ \(.*\)/, '') ?? p.name).join(', ');
  // Bei mehreren Tieren zeigt das Abzeichen das erste, für das es ein Zeichen gibt.
  const id = (p.tiere as string[]).find(zeichenVon);
  p.bild = id ?? `punkt-${p.bereich}`;
  if (!bilder.has(p.bild)) bilder.set(p.bild, abzeichen(id && zeichenVon(id), WELTEN[p.bereich].satt));
}

for (const [art, { bereich, zeichen }] of Object.entries(ARTEN)) bilder.set(`art-${art}`, abzeichen(zeichen, WELTEN[bereich].satt, true));

/** Eine Gruppe steht immer in genau einer der beiden Ebenen. */
function gruppenfilter(ebene: 'orte-nah' | 'orte-an', an: Set<string>) {
  // Statt einer ganzen Gruppe kann auch eine einzelne Art eingeschaltet sein, etwa „aufzug“.
  const drin = ['any', ...['gruppe', 'art'].map((f) => ['in', ['get', f], ['literal', [...an]]])];
  return (ebene === 'orte-an' ? drin : ['!', drin]) as never;
}

// Ohne "glyphs" zeichnet MapLibre Beschriftungen mit den Schriften des Geräts.
const stil: StyleSpecification = {
  version: 8,
  sources: {
    grenze: quelle({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [daten.grenze] } }),
    flaechen: quelle(daten.flaechen), wege: quelle(daten.wege), punkte: quelle(daten.punkte), einrichtungen: quelle(einrichtungsKarte),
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
    // Plätze gehören zum Weg: Ihr Rand liegt unter allen Wegen, ihre Fläche über den Wegrändern. So geht beides ineinander über.
    { id: 'platz-rand', type: 'line', source: 'flaechen', filter: ['==', ['get', 'art'], 'platz'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#a58d6c', 'line-width': breite(1.2, 5) } },
    { id: 'weg-rand', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#a58d6c', 'line-width': breite(3.2, 28) } },
    { id: 'platz', type: 'fill', source: 'flaechen', filter: ['==', ['get', 'art'], 'platz'], paint: { 'fill-color': '#fffdf7' } },
    { id: 'weg', type: 'line', source: 'wege', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffdf7', 'line-width': breite(2, 23) } },
    { id: 'treppe', type: 'line', source: 'wege', filter: ['get', 'treppe'], paint: { 'line-color': '#6b5538', 'line-width': breite(2, 23), 'line-dasharray': [0.15, 0.15] } },
    // Nur in der Ich-Perspektive. Echte Höhen gibt es in den Daten nicht, alle Gebäude sind gleich hoch.
    // Tierhäuser bleiben flach, damit Wege und Tiere darin zu sehen sind.
    { id: 'gebaeude-hoch', type: 'fill-extrusion', source: 'flaechen', filter: ['all', ['==', ['get', 'art'], 'gebaeude'], ['!', ['has', 'tiere']]], layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': welt('hell', '#cdbda6'), 'fill-extrusion-height': 4, 'fill-extrusion-opacity': 0.75 } },
    // Einrichtungen: nah heran immer, soweit Platz ist. Eingeschaltete Gruppen in jeder Zoomstufe und vollständig.
    ...(['orte-nah', 'orte-an'] as const).map((id) => ({
      id, type: 'symbol' as const, source: 'einrichtungen', minzoom: id === 'orte-nah' ? 17.2 : 0, filter: gruppenfilter(id, new Set()),
      layout: {
        'icon-image': ['concat', 'art-', ['get', 'art']] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 0.9] as never, 'icon-padding': 0,
        'icon-allow-overlap': id === 'orte-an', 'icon-ignore-placement': false,
        'text-field': ['step', ['zoom'], '', 17.2, ['get', 'name']] as never, 'text-font': ['sans-serif'], 'text-size': 12,
        'text-anchor': 'top' as const, 'text-offset': [0, 1.25] as [number, number], 'text-max-width': 8, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#16344a', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
    })),
    ...([['tiere-punkte', 'punkte'], ['tiere-flaechen', 'flaechen']] as const).map(([id, source]) => ({
      id, type: 'symbol' as const, source, filter: ['has', 'tiere'] as never,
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

/** Abzeichen mit Bild oder Emoji des Geräts, rund für Tiere, eckig für Einrichtungen. Ohne beides ein kleiner Farbpunkt. */
function abzeichen(zeichen: string | HTMLImageElement | undefined, farbe: string, eckig = false): ImageData {
  const g = zeichen ? 84 : 36, c = document.createElement('canvas');
  c.width = c.height = g;
  const x = c.getContext('2d')!;
  x.beginPath();
  if (eckig) x.roundRect(6, 6, g - 12, g - 12, 16); else x.arc(g / 2, g / 2, g / 2 - 4, 0, 2 * Math.PI);
  x.fillStyle = zeichen ? '#fffaf0' : farbe;
  x.fill();
  x.lineWidth = 6;
  x.strokeStyle = zeichen ? farbe : '#fffaf0';
  x.stroke();
  if (zeichen instanceof HTMLImageElement) x.drawImage(zeichen, 13, 13, g - 26, g - 26);
  else if (zeichen) {
    x.font = '46px sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = '#000';
    x.fillText(zeichen, g / 2, g / 2 + 3);
  }
  return x.getImageData(0, 0, g, g);
}

/** Kontrastmodus: weiße Wege mit schwarzem Rand auf hellem Grund, Beschriftung schwarz auf weiß. */
const KONTRAST: [ebene: string, eigenschaft: string, wert: unknown][] = [
  ['grund', 'background-color', '#bdbdbd'], ['gelaende', 'fill-color', '#e6e6e6'], ['gehege', 'fill-color', '#fff'],
  ['gehege-rand', 'line-color', '#000'], ['gehege-rand', 'line-opacity', 1], ['wasser', 'fill-color', '#9fd0ff'], ['wasser', 'fill-outline-color', '#000'],
  ['gebaeude', 'fill-color', '#c4c4c4'], ['gebaeude', 'fill-outline-color', '#000'], ['gebaeude-hoch', 'fill-extrusion-color', '#c4c4c4'], ['weg-rand', 'line-color', '#000'], ['weg', 'line-color', '#fff'],
  ['platz', 'fill-color', '#fff'], ['platz-rand', 'line-color', '#000'], ['treppe', 'line-color', '#000'], ['route', 'line-color', '#0033cc'], ['route-rand', 'line-color', '#000'], ['zubringer', 'line-color', '#0033cc'],
  ...['tiere-punkte', 'tiere-flaechen', 'orte-nah', 'orte-an'].flatMap((e): [string, string, unknown][] => [[e, 'text-color', '#000'], [e, 'text-halo-color', '#fff'], [e, 'text-halo-width', 2.5]]),
];

/** Anklickbares Schild auf der Karte, etwa die nächste Fütterung oder ein Halt der Tour. */
export interface Schild { ort: string; klasse: string; text: string; /** nur nah heran sichtbar */ zusatz?: string; zeichen?: string; bild?: string; ansage: string; klick: () => void }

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

  constructor(behaelter: HTMLElement, beiTier: (ids: string[]) => void, beiBewegung: (vonHand: boolean, ganzerZoo: boolean) => void) {
    this.grenzen = daten.grenze.reduce((b, p) => b.extend(p), new LngLatBounds());
    const [w, s, o, n] = this.grenzen.toArray().flat();
    this.map = new Karte({
      container: behaelter, style: stil, bounds: this.grenzen, fitBoundsOptions: { padding: 12 },
      maxBounds: [[w - 0.006, s - 0.004], [o + 0.006, n + 0.004]], minZoom: 13, maxZoom: 20.5,
      maxPitch: 75, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      locale: { 'Map.Title': t('Karte des Zoogeländes') },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.bereit = new Promise((ok) => this.map.once('load', ok));
    this.map.once('style.load', () => { for (const [id, bild] of bilder) this.map.addImage(id, bild, { pixelRatio: 2 }); });
    // In der Übersicht zeigen Schilder nur Zeit und Bild, sonst verdecken sie einander.
    const nah = () => behaelter.classList.toggle('nah', this.map.getZoom() >= 17);
    this.map.on('zoom', nah);
    // Ganz zu sehen ist der Zoo, solange die Ansicht nicht näher ist als beim Einpassen.
    const ganz = () => this.map.getZoom() <= (this.map.cameraForBounds(this.grenzen, { padding: 12 })?.zoom ?? 0) + 0.3;
    this.map.on('dragstart', () => beiBewegung(true, ganz()));
    this.map.on('moveend', () => { if (!this.ich) beiBewegung(false, ganz()); });
    for (const [e, an] of [['touchstart', true], ['touchend', false], ['touchcancel', false]] as const) this.map.getCanvasContainer().addEventListener(e, () => { this.finger = an; }, { passive: true });
    const ebenen = ['tiere-punkte', 'tiere-flaechen', 'orte-an', 'orte-nah'];
    this.map.on('click', ebenen, (e) => {
      // Je nach MapLibre-Version kommen Listen als Array oder als JSON-Text zurück.
      const t = e.features?.[0]?.properties.tiere as string[] | string | undefined;
      if (t) beiTier(typeof t === 'string' ? JSON.parse(t) as string[] : t);
    });
    this.map.on('mouseenter', ebenen, () => { this.map.getCanvas().style.cursor = 'pointer'; });
    this.map.on('mouseleave', ebenen, () => { this.map.getCanvas().style.cursor = ''; });
  }

  private schilder = new Map<string, { kennung: string; marken: Marker[] }>();
  /** Ersetzt die Schilder einer Gruppe, aber nur bei Änderung, damit der Fokus nicht springt. */
  zeigeSchilder(gruppe: string, liste: Schild[]) {
    const kennung = JSON.stringify(liste), alt = this.schilder.get(gruppe);
    if (alt?.kennung === kennung) return;
    alt?.marken.forEach((m) => m.remove());
    const marken = liste.flatMap((s) => {
      const p = kartenort(s.ort);
      if (!p) return [];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `schild ${s.klasse}${s.zeichen || s.bild ? '' : ' ohne-bild'}`;
      if (s.bild) { const i = document.createElement('img'); i.src = s.bild; i.alt = ''; b.append(i, ' '); }
      b.append(s.zeichen ? `${s.zeichen} ${s.text}` : s.text);
      if (s.zusatz) { const z = document.createElement('span'); z.textContent = ` ${s.zusatz}`; b.append(z); }
      b.addEventListener('click', (e) => { e.stopPropagation(); s.klick(); });
      const m = new Marker({ element: b, ...(s.klasse.startsWith('halt') ? { anchor: 'left', offset: [12, 0] } : { anchor: 'bottom', offset: [0, -14] }) }).setLngLat(p).addTo(this.map);
      // MapLibre vergibt selbst eine Beschriftung, deshalb erst danach.
      b.setAttribute('aria-label', s.ansage);
      return [m];
    });
    this.schilder.set(gruppe, { kennung, marken });
  }

  async setzeKontrast(an: boolean) {
    await this.bereit;
    for (const [ebene, eigenschaft, wert] of KONTRAST) {
      const normal = (stil.layers.find((l) => l.id === ebene)!.paint as Record<string, unknown>)[eigenschaft];
      this.map.setPaintProperty(ebene, eigenschaft as never, (an ? wert : normal) as never);
    }
  }

  /** Blendet Gruppen von Einrichtungen in allen Zoomstufen ein. */
  async zeigeGruppen(an: Set<string>) {
    await this.bereit;
    for (const e of ['orte-nah', 'orte-an'] as const) this.map.setFilter(e, gruppenfilter(e, an));
    // Eingeschaltete Einrichtungen gehen vor, sonst würden Tiere sie verdecken.
    this.map.moveLayer('orte-an', an.size ? 'genauigkeit' : 'tiere-punkte');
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
  // ---------- Ich-Perspektive ----------
  private ich: { punkt: Punkt; richtung: number; neigung: number; zoom: number | null } | null = null;
  private finger = false;
  get istIch() { return !!this.ich; }
  /** Blick aus Augenhöhe: Die Karte dreht und neigt sich mit, Tiere und Orte stehen aufrecht darin. */
  async starteIch(punkt: Punkt, richtung: number) {
    await this.bereit;
    const { map } = this;
    map.stop();
    map.dragPan.disable();
    this.ich = { punkt, richtung, neigung: 60, zoom: 19.3 };
    this.stelleEbenen(true);
    map.setSky({ 'sky-color': '#a9d3ea', 'horizon-color': '#f7ecd2', 'fog-color': '#f7ecd2', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 });
    requestAnimationFrame(this.schwenke);
  }
  richte(neu: { punkt?: Punkt; richtung?: number; neigung?: number }) { if (this.ich) Object.assign(this.ich, neu); }
  beendeIch() {
    if (!this.ich) return;
    this.ich = null;
    delete this.map.getContainer().dataset.blick;
    const { map } = this;
    map.dragPan.enable();
    this.stelleEbenen(false);
    map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, zoom: Math.min(map.getZoom(), 18) });
  }
  private stelleEbenen(ich: boolean) {
    const { map } = this;
    map.setLayoutProperty('gebaeude-hoch', 'visibility', ich ? 'visible' : 'none');
    for (const [id, breit] of [['route-rand', 20], ['route', 14], ['route-punkte', 4.5]] as const) map.setPaintProperty(id, 'line-width', ich ? breit : (stil.layers.find((l) => l.id === id)!.paint as Record<string, never>)['line-width']);
    for (const id of ['tiere-punkte', 'tiere-flaechen', 'orte-an']) {
      const normal = stil.layers.find((l) => l.id === id)!.layout as Record<string, unknown>;
      map.setLayoutProperty(id, 'icon-allow-overlap', (ich || normal['icon-allow-overlap']) as never);
      map.setLayoutProperty(id, 'icon-size', (ich ? 1.35 : normal['icon-size']) as never);
    }
  }
  /** Gleitet Bild für Bild zur gemeldeten Lage, sonst zittert die Karte mit den Sensoren. */
  private schwenke = () => {
    const { ich, map } = this;
    if (!ich) return;
    requestAnimationFrame(this.schwenke);
    if (this.finger) { ich.zoom = null; return; }
    const m = map.getCenter(), [dr, dn] = [drehung(map.getBearing(), ich.richtung), ich.neigung - map.getPitch()];
    const [dx, dy] = [ich.punkt[0] - m.lng, ich.punkt[1] - m.lat], dz = ich.zoom === null ? 0 : ich.zoom - map.getZoom();
    if (Math.abs(dr) < 0.3 && Math.abs(dn) < 0.3 && Math.hypot(dx, dy) < 5e-7 && Math.abs(dz) < 0.01) { ich.zoom = null; if (map.getPadding().top) return; }
    const f = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.14;
    map.getContainer().dataset.blick = `${Math.round(map.getBearing())},${Math.round(map.getPitch())}`;
    map.jumpTo({ center: [m.lng + dx * f, m.lat + dy * f], bearing: map.getBearing() + dr * f, pitch: map.getPitch() + dn * f, zoom: map.getZoom() + dz * f,
      // Der eigene Standort liegt im unteren Drittel, davor ist Platz für den Weg.
      padding: { top: map.getContainer().clientHeight * 0.4, bottom: 0, left: 0, right: 0 } });
  };

  sicht(): [number, number, number] { const { lng, lat } = this.map.getCenter(); return [Number(lng.toFixed(6)), Number(lat.toFixed(6)), Number(this.map.getZoom().toFixed(2))]; }
  setzeSicht([lng, lat, zoom]: [number, number, number]) { this.map.jumpTo({ center: [lng, lat], zoom }); }

  /** Holt einen Punkt in die Mitte. Näher heran nur, wenn die Ansicht noch weit weg ist. */
  zentriere(p: Punkt, heran: boolean) {
    if (this.ich) return;
    const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.map.easeTo({ center: p, zoom: heran ? Math.max(this.map.getZoom(), 17.5) : this.map.getZoom(), animate: !ruhig, duration: 600 });
  }
  passeEin(punkte: Punkt[]) {
    if (this.ich) return;
    const b = punkte.length ? punkte.reduce((x, p) => x.extend(p), new LngLatBounds()) : this.grenzen;
    const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Erst nach dem Layout: das Bedienfeld kann gerade seine Höhe geändert haben.
    requestAnimationFrame(() => { if (this.ich) return; this.map.resize(); this.map.fitBounds(b, { padding: punkte.length ? { top: 110, bottom: 40, left: 40, right: 75 } : 12, maxZoom: 18.5, animate: !ruhig, duration: 600 }); });
  }
}
