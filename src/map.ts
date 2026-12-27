import { LngLatBounds, Map as MapView, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, FeatureCollection } from 'geojson';
import { facilityMap, map as mapData, mapPosition, places } from './data.ts';
import type { Point } from './lib/geo.ts';
import { circle, type Position } from './lib/position.ts';
import { isEnglish, t } from './language.ts';
import { IMAGES } from './images.ts';
import { KINDS, ZONES, ICONS } from './zones.ts';
import { rotation } from './lib/heading.ts';

// The attribution is fixed in the HTML so that it stays visible even without the map.
setWorkerUrl(new URL(workerUrl, document.baseURI).href);

const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
const line = (c: Point[]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } });
const geojsonSource = (data: FeatureCollection | Feature) => ({ type: 'geojson' as const, data });
const widthByZoom = (a: number, b: number) => ['interpolate', ['exponential', 2], ['zoom'], 15, a, 20, b] as never;

const zoneColor = (tone: 'light' | 'strong', otherwise: string) => ['match', ['get', 'zone'], ...Object.entries(ZONES).flatMap(([k, v]) => [k, v[tone]]), otherwise] as never;

// Load before the map, the badges are drawn from these. If one is missing, the coloured dot remains.
const loadedImages = new Map(await Promise.all(Object.entries(IMAGES).map(async ([id, url]): Promise<[string, HTMLImageElement | undefined]> => {
  const b = new Image();
  b.src = url;
  return [id, await b.decode().then(() => b, () => undefined)];
})));
const iconOf = (id: string) => loadedImages.get(id) ?? ICONS[id];

const images = new Map<string, ImageData>();
for (const { features } of [mapData.areas, mapData.points]) for (const { properties: p } of features) {
  if (!p?.animals) continue;
  if (isEnglish) p.name = (p.animals as string[]).map((id) => places.find((o) => o.id === id)?.name.replace(/ \(.*\)/, '') ?? p.name).join(', ');
  // With several animals the badge shows the first one that has an icon.
  const id = (p.animals as string[]).find(iconOf);
  p.image = id ?? `dot-${p.zone}`;
  if (!images.has(p.image)) images.set(p.image, badge(id && iconOf(id), ZONES[p.zone].strong));
}

for (const [kind, { zone, icon }] of Object.entries(KINDS)) images.set(`kind-${kind}`, badge(icon, ZONES[zone].strong, true));

/** A group is always in exactly one of the two layers. */
function groupFilter(layer: 'places-near' | 'places-on', on: Set<string>) {
  // Instead of a whole group a single kind can be switched on too, such as "lift".
  const inside = ['any', ...['group', 'kind'].map((f) => ['in', ['get', f], ['literal', [...on]]])];
  return (layer === 'places-on' ? inside : ['!', inside]) as never;
}

// Without "glyphs" MapLibre draws labels with the fonts of the device.
const styleSpec: StyleSpecification = {
  version: 8,
  sources: {
    boundary: geojsonSource({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [mapData.boundary] } }),
    areas: geojsonSource(mapData.areas), paths: geojsonSource(mapData.paths), points: geojsonSource(mapData.points), facilities: geojsonSource(facilityMap),
    connectors: geojsonSource(empty), route: geojsonSource(empty), accuracy: geojsonSource(empty),
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#e3d3b0' } },
    { id: 'grounds', type: 'fill', source: 'boundary', paint: { 'fill-color': '#f7ecd2' } },
    { id: 'enclosure', type: 'fill', source: 'areas', filter: ['==', ['get', 'kind'], 'enclosure'], paint: { 'fill-color': zoneColor('light', '#e3dbb4') } },
    { id: 'enclosure-border', type: 'line', source: 'areas', filter: ['==', ['get', 'kind'], 'enclosure'], paint: { 'line-color': zoneColor('strong', '#a3966a'), 'line-width': 1.2, 'line-opacity': 0.75 } },
    { id: 'water', type: 'fill', source: 'areas', filter: ['==', ['get', 'kind'], 'water'], paint: { 'fill-color': '#7fbfe0', 'fill-outline-color': '#3f8db5' } },
    { id: 'construction', type: 'fill', source: 'areas', filter: ['==', ['get', 'kind'], 'construction'], paint: { 'fill-color': '#d9cdb8' } },
    { id: 'construction-border', type: 'line', source: 'areas', filter: ['==', ['get', 'kind'], 'construction'], paint: { 'line-color': '#c65a00', 'line-width': 2.5, 'line-dasharray': [2, 1.5] } },
    { id: 'building', type: 'fill', source: 'areas', filter: ['==', ['get', 'kind'], 'building'], paint: { 'fill-color': zoneColor('light', '#cdbda6'), 'fill-outline-color': '#806a50' } },
    // Plazas belong to the path: their border lies below all paths, their area above the path borders. That way both blend.
    { id: 'plaza-border', type: 'line', source: 'areas', filter: ['==', ['get', 'kind'], 'plaza'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#a58d6c', 'line-width': widthByZoom(1.2, 5) } },
    { id: 'path-border', type: 'line', source: 'paths', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#a58d6c', 'line-width': widthByZoom(3.2, 28) } },
    { id: 'plaza', type: 'fill', source: 'areas', filter: ['==', ['get', 'kind'], 'plaza'], paint: { 'fill-color': '#fffdf7' } },
    { id: 'path', type: 'line', source: 'paths', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffdf7', 'line-width': widthByZoom(2, 23) } },
    { id: 'stairs', type: 'line', source: 'paths', filter: ['get', 'stairs'], paint: { 'line-color': '#6b5538', 'line-width': widthByZoom(2, 23), 'line-dasharray': [0.15, 0.15] } },
    // Only in first-person view. The data has no real heights, all buildings are equally tall.
    // Animal houses stay flat so that paths and animals inside remain visible.
    { id: 'buildings-3d', type: 'fill-extrusion', source: 'areas', filter: ['all', ['==', ['get', 'kind'], 'building'], ['!', ['has', 'animals']]], layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': zoneColor('light', '#cdbda6'), 'fill-extrusion-height': 4, 'fill-extrusion-opacity': 0.75 } },
    // Facilities: always when zoomed in, as far as there is room. Switched-on groups at every zoom level and complete.
    ...(['places-near', 'places-on'] as const).map((id) => ({
      id, type: 'symbol' as const, source: 'facilities', minzoom: id === 'places-near' ? 17.2 : 0, filter: groupFilter(id, new Set()),
      layout: {
        'icon-image': ['concat', 'kind-', ['get', 'kind']] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 0.9] as never, 'icon-padding': 0,
        'icon-allow-overlap': id === 'places-on', 'icon-ignore-placement': false,
        'text-field': ['step', ['zoom'], '', 17.2, ['get', 'name']] as never, 'text-font': ['sans-serif'], 'text-size': 12,
        'text-anchor': 'top' as const, 'text-offset': [0, 1.25] as [number, number], 'text-max-width': 8, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#16344a', 'text-halo-color': '#fff', 'text-halo-width': 1.8 },
    })),
    ...([['animal-points', 'points'], ['animal-areas', 'areas']] as const).map(([id, source]) => ({
      id, type: 'symbol' as const, source, filter: ['has', 'animals'] as never,
      layout: {
        'icon-image': ['get', 'image'] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 1] as never, 'icon-padding': 0,
        'text-field': ['get', 'name'] as never, 'text-font': ['sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 15] as never,
        'text-anchor': 'top' as const, 'text-offset': ['interpolate', ['linear'], ['zoom'], 15, ['literal', [0, 0.95]], 18, ['literal', [0, 1.2]]] as never,
        'text-max-width': 7, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#2c1b0d', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.8 },
    })),
    { id: 'accuracy', type: 'fill', source: 'accuracy', paint: { 'fill-color': '#1259c3', 'fill-opacity': 0.18, 'fill-outline-color': '#1259c3' } },
    { id: 'route-border', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fffdf7', 'line-width': 13 } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#00572d', 'line-width': 9 } },
    { id: 'route-dots', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 3.2, 'line-dasharray': [0, 3.4] } },
    { id: 'connectors', type: 'line', source: 'connectors', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#00572d', 'line-width': 4, 'line-dasharray': [0, 2] } },
  ],
};

/** Badge with an image or device emoji, round for animals, square for facilities. Without either a small coloured dot. */
function badge(icon: string | HTMLImageElement | undefined, color: string, square = false): ImageData {
  const g = icon ? 84 : 36, c = document.createElement('canvas');
  c.width = c.height = g;
  const x = c.getContext('2d')!;
  x.beginPath();
  if (square) x.roundRect(6, 6, g - 12, g - 12, 16); else x.arc(g / 2, g / 2, g / 2 - 4, 0, 2 * Math.PI);
  x.fillStyle = icon ? '#fffaf0' : color;
  x.fill();
  x.lineWidth = 6;
  x.strokeStyle = icon ? color : '#fffaf0';
  x.stroke();
  if (icon instanceof HTMLImageElement) x.drawImage(icon, 13, 13, g - 26, g - 26);
  else if (icon) {
    x.font = '46px sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = '#000';
    x.fillText(icon, g / 2, g / 2 + 3);
  }
  return x.getImageData(0, 0, g, g);
}

/** Contrast mode: white paths with a black border on a light ground, labels black on white. */
const CONTRAST: [layer: string, property: string, value: unknown][] = [
  ['ground', 'background-color', '#bdbdbd'], ['grounds', 'fill-color', '#e6e6e6'], ['enclosure', 'fill-color', '#fff'],
  ['enclosure-border', 'line-color', '#000'], ['enclosure-border', 'line-opacity', 1], ['water', 'fill-color', '#9fd0ff'], ['water', 'fill-outline-color', '#000'],
  ['building', 'fill-color', '#c4c4c4'], ['building', 'fill-outline-color', '#000'], ['buildings-3d', 'fill-extrusion-color', '#c4c4c4'], ['path-border', 'line-color', '#000'], ['path', 'line-color', '#fff'],
  ['plaza', 'fill-color', '#fff'], ['plaza-border', 'line-color', '#000'], ['stairs', 'line-color', '#000'], ['route', 'line-color', '#0033cc'], ['route-border', 'line-color', '#000'], ['connectors', 'line-color', '#0033cc'],
  ...['animal-points', 'animal-areas', 'places-near', 'places-on'].flatMap((e): [string, string, unknown][] => [[e, 'text-color', '#000'], [e, 'text-halo-color', '#fff'], [e, 'text-halo-width', 2.5]]),
];

/** Tappable sign on the map, such as the next feeding or a stop of the tour. */
export interface Sign { place: string; className: string; text: string; /** only visible when zoomed in */ extra?: string; icon?: string; image?: string; announcement: string; click: () => void }

function pin(className: string): HTMLElement {
  const e = document.createElement('div');
  e.className = `pin ${className}`;
  return e;
}

export class MapHandle {
  readonly map: MapView;
  private loaded: Promise<unknown>;
  private markers = { start: new Marker({ element: pin('start') }), target: new Marker({ element: pin('target'), anchor: 'bottom' }), me: new Marker({ element: pin('me') }) };
  private limits: LngLatBounds;

  constructor(container: HTMLElement, onAnimalTap: (ids: string[]) => void, onMove: (byHand: boolean, wholeZoo: boolean) => void) {
    this.limits = mapData.boundary.reduce((b, p) => b.extend(p), new LngLatBounds());
    const [w, s, e, n] = this.limits.toArray().flat();
    this.map = new MapView({
      container, style: styleSpec, bounds: this.limits, fitBoundsOptions: { padding: 12 },
      maxBounds: [[w - 0.006, s - 0.004], [e + 0.006, n + 0.004]], minZoom: 13, maxZoom: 20.5,
      maxPitch: 75, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      locale: { 'Map.Title': t('Karte des Zoogeländes') },
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();
    this.loaded = new Promise((ok) => this.map.once('load', ok));
    this.map.once('style.load', () => { for (const [id, image] of images) this.map.addImage(id, image, { pixelRatio: 2 }); });
    // In the overview signs only show time and image, otherwise they cover each other.
    const near = () => container.classList.toggle('near', this.map.getZoom() >= 17);
    this.map.on('zoom', near);
    // The whole zoo is visible as long as the view is no closer than after fitting.
    const whole = () => this.map.getZoom() <= (this.map.cameraForBounds(this.limits, { padding: 12 })?.zoom ?? 0) + 0.3;
    this.map.on('dragstart', () => onMove(true, whole()));
    this.map.on('moveend', () => { if (!this.me) onMove(false, whole()); });
    for (const [e, on] of [['touchstart', true], ['touchend', false], ['touchcancel', false]] as const) this.map.getCanvasContainer().addEventListener(e, () => { this.pointers = on; }, { passive: true });
    const tappable = ['animal-points', 'animal-areas', 'places-on', 'places-near'];
    this.map.on('click', tappable, (e) => {
      // Depending on the MapLibre version, lists come back as an array or as JSON text.
      const t = e.features?.[0]?.properties.animals as string[] | string | undefined;
      if (t) onAnimalTap(typeof t === 'string' ? JSON.parse(t) as string[] : t);
    });
    this.map.on('mouseenter', tappable, () => { this.map.getCanvas().style.cursor = 'pointer'; });
    this.map.on('mouseleave', tappable, () => { this.map.getCanvas().style.cursor = ''; });
  }

  private signs = new Map<string, { key: string; markers: Marker[] }>();
  /** Replaces the signs of a group, but only on change, so that the focus does not jump. */
  showSigns(group: string, list: Sign[]) {
    const key = JSON.stringify(list), previous = this.signs.get(group);
    if (previous?.key === key) return;
    previous?.markers.forEach((m) => m.remove());
    const markers = list.flatMap((s) => {
      const p = mapPosition(s.place);
      if (!p) return [];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `sign ${s.className}${s.icon || s.image ? '' : ' no-image'}`;
      if (s.image) { const i = document.createElement('img'); i.src = s.image; i.alt = ''; b.append(i, ' '); }
      b.append(s.icon ? `${s.icon} ${s.text}` : s.text);
      if (s.extra) { const z = document.createElement('span'); z.textContent = ` ${s.extra}`; b.append(z); }
      b.addEventListener('click', (e) => { e.stopPropagation(); s.click(); });
      const m = new Marker({ element: b, ...(s.className.startsWith('stop') ? { anchor: 'left', offset: [12, 0] } : { anchor: 'bottom', offset: [0, -14] }) }).setLngLat(p).addTo(this.map);
      // MapLibre assigns a label itself, hence only afterwards.
      b.setAttribute('aria-label', s.announcement);
      return [m];
    });
    this.signs.set(group, { key, markers });
  }

  async setContrast(on: boolean) {
    await this.loaded;
    for (const [layer, property, value] of CONTRAST) {
      const normal = (styleSpec.layers.find((l) => l.id === layer)!.paint as Record<string, unknown>)[property];
      this.map.setPaintProperty(layer, property as never, (on ? value : normal) as never);
    }
  }

  /** Shows groups of facilities at every zoom level. */
  async showGroups(on: Set<string>) {
    await this.loaded;
    for (const e of ['places-near', 'places-on'] as const) this.map.setFilter(e, groupFilter(e, on));
    // Switched-on facilities take precedence, otherwise animals would cover them.
    this.map.moveLayer('places-on', on.size ? 'accuracy' : 'animal-points');
  }

  private async setSource(id: string, d: FeatureCollection | Feature) {
    await this.loaded;
    (this.map.getSource(id) as GeoJSONSource).setData(d);
  }
  private setPin(m: Marker, p: Point | null) { if (p) m.setLngLat(p).addTo(this.map); else m.remove(); }

  /** start/target: markers; connectors: dashed lines beside the path. */
  show(route: Point[] | null, start: Point | null, target: Point | null, connectors: [Point, Point][] = []) {
    void this.setSource('route', route && route.length > 1 ? line(route) : empty);
    void this.setSource('connectors', { type: 'FeatureCollection', features: connectors.map(line) });
    this.setPin(this.markers.start, start);
    this.setPin(this.markers.target, target);
  }
  showPosition(p: Position | null) {
    void this.setSource('accuracy', p ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(p.point, p.accuracy)] } } : empty);
    this.setPin(this.markers.me, p?.point ?? null);
  }
  // ---------- First-person view ----------
  private me: { point: Point; direction: number; tilt: number; zoom: number | null } | null = null;
  private pointers = false;
  get isFirstPerson() { return !!this.me; }
  /** View from eye level: the map turns and tilts along, animals and places stand upright in it. */
  async startFirstPerson(point: Point, direction: number) {
    await this.loaded;
    const { map } = this;
    map.stop();
    map.dragPan.disable();
    this.me = { point, direction, tilt: 60, zoom: 19.3 };
    this.applyLayers(true);
    map.setSky({ 'sky-color': '#a9d3ea', 'horizon-color': '#f7ecd2', 'fog-color': '#f7ecd2', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 });
    requestAnimationFrame(this.glide);
  }
  alignMap(fresh: { point?: Point; direction?: number; tilt?: number }) { if (this.me) Object.assign(this.me, fresh); }
  leaveFirstPerson() {
    if (!this.me) return;
    this.me = null;
    delete this.map.getContainer().dataset.heading;
    const { map } = this;
    map.dragPan.enable();
    this.applyLayers(false);
    map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, zoom: Math.min(map.getZoom(), 18) });
  }
  private applyLayers(me: boolean) {
    const { map } = this;
    map.setLayoutProperty('buildings-3d', 'visibility', me ? 'visible' : 'none');
    for (const [id, wide] of [['route-border', 20], ['route', 14], ['route-dots', 4.5]] as const) map.setPaintProperty(id, 'line-width', me ? wide : (styleSpec.layers.find((l) => l.id === id)!.paint as Record<string, never>)['line-width']);
    for (const id of ['animal-points', 'animal-areas', 'places-on']) {
      const normal = styleSpec.layers.find((l) => l.id === id)!.layout as Record<string, unknown>;
      map.setLayoutProperty(id, 'icon-allow-overlap', (me || normal['icon-allow-overlap']) as never);
      map.setLayoutProperty(id, 'icon-size', (me ? 1.35 : normal['icon-size']) as never);
    }
  }
  /** Glides frame by frame to the reported attitude, otherwise the map jitters with the sensors. */
  private glide = () => {
    const { me, map } = this;
    if (!me) return;
    requestAnimationFrame(this.glide);
    if (this.pointers) { me.zoom = null; return; }
    const m = map.getCenter(), [dr, dn] = [rotation(map.getBearing(), me.direction), me.tilt - map.getPitch()];
    const [dx, dy] = [me.point[0] - m.lng, me.point[1] - m.lat], dz = me.zoom === null ? 0 : me.zoom - map.getZoom();
    if (Math.abs(dr) < 0.3 && Math.abs(dn) < 0.3 && Math.hypot(dx, dy) < 5e-7 && Math.abs(dz) < 0.01) { me.zoom = null; if (map.getPadding().top) return; }
    const f = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.14;
    map.getContainer().dataset.heading = `${Math.round(map.getBearing())},${Math.round(map.getPitch())}`;
    map.jumpTo({ center: [m.lng + dx * f, m.lat + dy * f], bearing: map.getBearing() + dr * f, pitch: map.getPitch() + dn * f, zoom: map.getZoom() + dz * f,
      // One's own position lies in the lower third, leaving room ahead for the path.
      padding: { top: map.getContainer().clientHeight * 0.4, bottom: 0, left: 0, right: 0 } });
  };

  view(): [number, number, number] { const { lng, lat } = this.map.getCenter(); return [Number(lng.toFixed(6)), Number(lat.toFixed(6)), Number(this.map.getZoom().toFixed(2))]; }
  setView([lng, lat, zoom]: [number, number, number]) { this.map.jumpTo({ center: [lng, lat], zoom }); }

  /** Brings a point to the centre. Only zooms in if the view is still far out. */
  centreOn(p: Point, closer: boolean) {
    if (this.me) return;
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.map.easeTo({ center: p, zoom: closer ? Math.max(this.map.getZoom(), 17.5) : this.map.getZoom(), animate: !quiet, duration: 600 });
  }
  fitView(points: Point[]) {
    if (this.me) return;
    const b = points.length ? points.reduce((x, p) => x.extend(p), new LngLatBounds()) : this.limits;
    const quiet = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Only after layout: the panel may just have changed its height.
    requestAnimationFrame(() => { if (this.me) return; this.map.resize(); this.map.fitBounds(b, { padding: points.length ? { top: 110, bottom: 40, left: 40, right: 75 } : 12, maxZoom: 18.5, animate: !quiet, duration: 600 }); });
  }
}
