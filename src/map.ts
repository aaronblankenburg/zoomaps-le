import { LngLatBounds, Map as MapView, type LngLat, Marker, setWorkerUrl, type GeoJSONSource, type StyleSpecification } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { Feature, FeatureCollection } from 'geojson';
import { facilityMap, map as mapData, mapPosition, places } from './data.ts';
import { haversine, type Point } from './lib/geo.ts';
import { circle, type Position } from './lib/position.ts';
import { isEnglish, t } from './language.ts';
import { IMAGES } from './images.ts';
import { KINDS, ZONES, ICONS, badgeColor } from './zones.ts';
import { HAZE, type Buildings } from './buildings.ts';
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

/** Main entrance and exit are always on the map. */
const gates: FeatureCollection = { type: 'FeatureCollection', features: places.filter((o) => o.id === 'main-entrance' || o.id === 'exit').map((o) => {
  images.set(o.id, badge(iconOf(o.id), badgeColor(o.id, o.zone)));
  return { type: 'Feature', properties: { name: o.name, animals: [o.id], image: o.id }, geometry: { type: 'Point', coordinates: o.points[0].point } };
}) };

/** Point inside an area, as far from its border as a coarse grid finds it. */
function centreOf(ring: Point[]): Point {
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]), [x0, y0] = [Math.min(...xs), Math.min(...ys)], [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  let best: Point = ring[0], most = -1;
  for (let i = 1; i < 16; i++) for (let k = 1; k < 16; k++) {
    const x = x0 + (w * i) / 16, y = y0 + (h * k) / 16;
    let within = false, d = Infinity;
    for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
      const [ax, ay] = ring[a], dx = ring[b][0] - ax, dy = ring[b][1] - ay;
      if ((ay > y) !== (ay + dy > y) && x < (dx * (y - ay)) / dy + ax) within = !within;
      const f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
      d = Math.min(d, Math.hypot((x - ax - f * dx) * 0.62, y - ay - f * dy));
    }
    if (within && d > most) { most = d; best = [x, y]; }
  }
  return best;
}
/** For the 3D view: there symbols may overlap, and MapLibre would repeat those of an area in every map tile. */
const centres: FeatureCollection = { type: 'FeatureCollection', features: mapData.areas.features.filter((f) => f.properties?.animals).map((f) => (
  { type: 'Feature', properties: f.properties, geometry: { type: 'Point', coordinates: centreOf((f.geometry as unknown as { coordinates: Point[][] }).coordinates[0]) } })) };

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
    areas: geojsonSource(mapData.areas), paths: geojsonSource(mapData.paths), points: geojsonSource(mapData.points), facilities: geojsonSource(facilityMap), centres: geojsonSource(centres), gates: geojsonSource(gates),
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
    ...([['animal-points', 'points'], ['animal-areas', 'areas'], ['animal-centres', 'centres']] as const).map(([id, source]) => ({
      id, type: 'symbol' as const, source, filter: ['has', 'animals'] as never,
      layout: {
        visibility: id === 'animal-centres' ? 'none' as const : 'visible' as const,
        'icon-image': ['get', 'image'] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.62, 18, 1] as never, 'icon-padding': 0,
        'text-field': ['get', 'name'] as never, 'text-font': ['sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 15] as never,
        'text-anchor': 'top' as const, 'text-offset': ['interpolate', ['linear'], ['zoom'], 15, ['literal', [0, 0.95]], 18, ['literal', [0, 1.2]]] as never,
        'text-max-width': 7, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#2c1b0d', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.8 },
    })),
    // Close together: smaller in the overview, with the name beside instead of below.
    { id: 'gates', type: 'symbol', source: 'gates',
      layout: {
        'icon-image': ['get', 'image'] as never, 'icon-size': ['interpolate', ['linear'], ['zoom'], 15, 0.5, 18, 1] as never, 'icon-padding': 0, 'icon-allow-overlap': true,
        'text-field': ['get', 'name'] as never, 'text-font': ['sans-serif'], 'text-size': ['interpolate', ['linear'], ['zoom'], 15, 11, 18, 15] as never,
        'text-anchor': 'left', 'text-offset': ['interpolate', ['linear'], ['zoom'], 15, ['literal', [1.05, 0]], 18, ['literal', [1.45, 0]]] as never, 'text-max-width': 12, 'text-padding': 1, 'text-optional': true,
      },
      paint: { 'text-color': '#2c1b0d', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.8 },
    },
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

/** Layers with animals and gates. */
const ANIMALS = ['animal-points', 'animal-areas', 'animal-centres', 'gates'];

/** Contrast mode: white paths with a black border on a light ground, labels black on white. */
const CONTRAST: [layer: string, property: string, value: unknown][] = [
  ['ground', 'background-color', '#bdbdbd'], ['grounds', 'fill-color', '#e6e6e6'], ['enclosure', 'fill-color', '#fff'],
  ['enclosure-border', 'line-color', '#000'], ['enclosure-border', 'line-opacity', 1], ['water', 'fill-color', '#9fd0ff'], ['water', 'fill-outline-color', '#000'],
  ['building', 'fill-color', '#c4c4c4'], ['building', 'fill-outline-color', '#000'], ['path-border', 'line-color', '#000'], ['path', 'line-color', '#fff'],
  ['plaza', 'fill-color', '#fff'], ['plaza-border', 'line-color', '#000'], ['stairs', 'line-color', '#000'], ['route', 'line-color', '#0033cc'], ['route-border', 'line-color', '#000'], ['connectors', 'line-color', '#0033cc'],
  ...[...ANIMALS, 'places-near', 'places-on'].flatMap((e): [string, string, unknown][] => [[e, 'text-color', '#000'], [e, 'text-halo-color', '#fff'], [e, 'text-halo-width', 2.5]]),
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
  private markers = { start: new Marker({ element: pin('start') }), target: new Marker({ element: pin('target'), anchor: 'bottom' }), me: new Marker({ element: pin('me') }), card: new Marker({ element: pin('target'), anchor: 'bottom' }) };
  private limits: LngLatBounds;

  /** onTap: ids of the animals or facility, empty beside them. onHold: pressed for longer or clicked with the right button. */
  constructor(container: HTMLElement, onTap: (ids: string[]) => void, onHold: (p: Point) => void, onMove: (byHand: boolean, wholeZoo: boolean) => void) {
    this.limits = mapData.boundary.reduce((b, p) => b.extend(p), new LngLatBounds());
    const [w, s, e, n] = this.limits.toArray().flat();
    this.map = new MapView({
      container, style: styleSpec, bounds: this.limits, fitBoundsOptions: { padding: 12 },
      maxBounds: [[w - 0.006, s - 0.004], [e + 0.006, n + 0.004]], minZoom: 13, maxZoom: 20.5,
      maxPitch: 75, attributionControl: false,
      locale: { 'Map.Title': t('Karte des Zoogeländes') },
    });
    this.loaded = new Promise((ok) => this.map.once('load', ok));
    this.map.once('style.load', () => { for (const [id, image] of images) this.map.addImage(id, image, { pixelRatio: 2 }); });
    // In the overview signs only show time and image, otherwise they cover each other.
    const near = () => container.classList.toggle('near', this.map.getZoom() >= 17);
    this.map.on('zoom', near);
    // The whole zoo is visible as long as the view is no closer than after fitting.
    const whole = () => this.map.getZoom() <= (this.map.cameraForBounds(this.limits, { padding: 12 })?.zoom ?? 0) + 0.3;
    this.map.on('dragstart', () => { if (this.me) { this.me.free = true; this.setTurning(true); } onMove(true, whole()); });
    this.map.on('moveend', () => { if (!this.me) onMove(false, whole()); });
    for (const [e, on] of [['touchstart', true], ['touchend', false], ['touchcancel', false]] as const) this.map.getCanvasContainer().addEventListener(e, () => { this.pointers = on; }, { passive: true });
    const tappable = [...ANIMALS, 'places-on', 'places-near'];
    // In the haze of the 3D view nothing invisible reacts.
    const inHaze = (p: LngLat) => !!this.me && haversine([p.lng, p.lat], this.map.getCenter().toArray()) > HAZE[1];
    // The release after a long press is not a tap.
    let held = false;
    this.map.on('click', (e) => {
      if (held) return;
      // Depending on the MapLibre version, lists come back as an array or as JSON text.
      const t = inHaze(e.lngLat) || !this.map.getLayer('gates') ? undefined : this.map.queryRenderedFeatures(e.point, { layers: tappable })[0]?.properties.animals as string[] | string | undefined;
      onTap(!t ? [] : typeof t === 'string' ? JSON.parse(t) as string[] : t);
    });
    const box = this.map.getCanvasContainer();
    let timer = 0, finger: [number, number] | null = null;
    const hold = (at: LngLat) => { if (!inHaze(at)) onHold([at.lng, at.lat]); };
    const holdFinger = () => {
      clearTimeout(timer);
      if (!finger || held) return;
      const r = box.getBoundingClientRect();
      held = true;
      if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(15);
      hold(this.map.unproject([finger[0] - r.left, finger[1] - r.top]));
    };
    const letGo = () => { clearTimeout(timer); finger = null; };
    box.addEventListener('touchstart', (e) => {
      letGo();
      held = false;
      if (e.touches.length !== 1 || (e.target as Element).closest('.maplibregl-marker')) return;
      finger = [e.touches[0].clientX, e.touches[0].clientY];
      timer = setTimeout(holdFinger, 500);
    }, { passive: true });
    box.addEventListener('touchmove', (e) => { if (finger && Math.hypot(e.touches[0].clientX - finger[0], e.touches[0].clientY - finger[1]) > 8) letGo(); }, { passive: true });
    for (const e of ['touchend', 'touchcancel']) box.addEventListener(e, letGo);
    // Android reports a long press itself, usually a little earlier. With a mouse it is the right button.
    this.map.on('contextmenu', (e) => { if (finger) holdFinger(); else if (!held) hold(e.lngLat); });
    // Everything above the map steps back while a hand moves it.
    let calm = 0;
    this.map.on('movestart', (e) => { if (!e.originalEvent) return; clearTimeout(calm); container.parentElement!.classList.add('moving'); });
    this.map.on('moveend', () => { clearTimeout(calm); calm = setTimeout(() => container.parentElement!.classList.remove('moving'), 600); });
    const compass = () => {
      const b = document.getElementById('compass')!, turned = Math.abs(this.map.getBearing()) > 0.5 || this.map.getPitch() > 0.5;
      b.hidden = !turned;
      b.querySelector('svg')!.style.transform = `rotate(${-this.map.getBearing()}deg)`;
    };
    for (const e of ['rotate', 'pitch'] as const) this.map.on(e, compass);
    this.map.on('mouseenter', tappable, () => { this.map.getCanvas().style.cursor = 'pointer'; });
    this.map.on('mouseleave', tappable, () => { this.map.getCanvas().style.cursor = ''; });
  }

  /** In the 3D view the map turns by itself. Only whoever looks around freely turns it by hand. */
  private setTurning(on: boolean) {
    const { map } = this;
    for (const x of [map.dragRotate, map.touchPitch]) if (on) x.enable(); else x.disable();
    for (const x of [map.touchZoomRotate, map.keyboard]) if (on) x.enableRotation(); else x.disableRotation();
  }
  north() { this.map.easeTo({ bearing: 0, pitch: 0, animate: !matchMedia('(prefers-reduced-motion: reduce)').matches, duration: 400 }); }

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

  private contrast = false;
  async setContrast(on: boolean) {
    await this.loaded;
    this.contrast = on;
    if (this.buildings) this.buildings.contrast = on;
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
  show(route: Point[] | null, start: Point | null, target: Point | null, connectors: [Point, Point][] = [], targetId = '') {
    if (targetId !== this.targetId) { this.targetId = targetId; this.fadedAt = null; }
    void this.setSource('route', route && route.length > 1 ? line(route) : empty);
    void this.setSource('connectors', { type: 'FeatureCollection', features: connectors.map(line) });
    this.setPin(this.markers.start, start);
    this.setPin(this.markers.target, target);
  }
  /** Pin of the place whose card is open. Moves the map if the card would cover it. */
  showCard(o: { id: string; points: { point: Point }[] } | null) {
    const p = o && (mapPosition(o.id) ?? o.points[0]?.point ?? null);
    this.setPin(this.markers.card, p);
    if (p) requestAnimationFrame(() => {
      this.map.resize();
      const { x, y } = this.map.project(p), { clientWidth: w, clientHeight: h } = this.map.getContainer();
      if (!this.me && (x < 30 || x > w - 30 || y < 90 || y > h - 30)) this.centreOn(p, false);
    });
  }
  showPosition(p: Position | null) {
    void this.setSource('accuracy', p ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [circle(p.point, p.accuracy)] } } : empty);
    this.setPin(this.markers.me, p?.point ?? null);
  }
  // ---------- First-person view ----------
  /** free: moved by hand, the view no longer follows until resume(). */
  private me: { point: Point; direction: number; tilt: number; zoom: number | null; free: boolean } | null = null;
  private buildings: Buildings | null = null;
  private targetId = '';
  /** Where the symbols were last faded for. */
  private fadedAt: Point | null = null;
  private pointers = false;
  get isFirstPerson() { return !!this.me; }
  /** View from eye level: the map turns and tilts along, animals and places stand upright in it. */
  async startFirstPerson(point: Point, direction: number) {
    await this.loaded;
    const { map } = this;
    map.stop();
    this.me = { point, direction, tilt: 60, zoom: 19.3, free: false };
    this.setTurning(false);
    if (!this.buildings) {
      // Only now, as the flat map does without them. Without them the view still works.
      const module = await import('./buildings.ts').catch((f: unknown) => { console.error(f); return null; });
      if (module) this.buildings ??= new module.Buildings(map);
    }
    if (!this.me) return;
    if (this.buildings) { this.buildings.contrast = this.contrast; for (const l of this.buildings.layers()) if (!map.getLayer(l.id)) map.addLayer(l, 'places-near'); }
    this.applyLayers(true);
    map.setSky({ 'sky-color': '#a9d3ea', 'horizon-color': '#f7ecd2', 'fog-color': '#f7ecd2', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 });
    requestAnimationFrame(this.glide);
  }
  alignMap(fresh: { point?: Point; direction?: number; tilt?: number }) { if (this.me) Object.assign(this.me, fresh); }
  /** Back to one's own position after moving by hand. Returns false if the view is there already. */
  resume(): boolean {
    if (!this.me?.free) return false;
    this.map.stop();
    Object.assign(this.me, { free: false, zoom: 19.3 });
    this.setTurning(false);
    return true;
  }
  leaveFirstPerson() {
    if (!this.me) return;
    this.me = null;
    this.setTurning(true);
    delete this.map.getContainer().dataset.heading;
    delete this.map.getContainer().dataset.roof;
    const { map } = this;
    for (const id of ['haze', 'houses']) if (map.getLayer(id)) map.removeLayer(id);
    this.applyLayers(false);
    map.jumpTo({ pitch: 0, bearing: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 }, zoom: Math.min(map.getZoom(), 18) });
  }
  private applyLayers(me: boolean) {
    const { map } = this;
    map.setLayoutProperty('animal-areas', 'visibility', me ? 'none' : 'visible');
    map.setLayoutProperty('animal-centres', 'visibility', me ? 'visible' : 'none');
    this.fadedAt = null;
    if (!me) this.fadeSymbols(null);
    for (const [id, wide] of [['route-border', 20], ['route', 14], ['route-dots', 4.5]] as const) map.setPaintProperty(id, 'line-width', me ? wide : (styleSpec.layers.find((l) => l.id === id)!.paint as Record<string, never>)['line-width']);
    for (const id of [...ANIMALS, 'places-on']) {
      const normal = styleSpec.layers.find((l) => l.id === id)!.layout as Record<string, unknown>;
      map.setLayoutProperty(id, 'icon-allow-overlap', (me || normal['icon-allow-overlap']) as never);
    }
  }
  /** Symbols get smaller and paler with the distance, like the ground in the haze. The target stays. Without a point everything is as on the flat map. */
  private fadeSymbols(at: Point | null) {
    const { map } = this, distance = at && ['distance', { type: 'Point', coordinates: at }];
    const pale = (from: number, to: number) => ['interpolate', ['linear'], distance, from, 1, to, 0];
    for (const id of [...ANIMALS, 'places-on', 'places-near']) {
      const animals = ANIMALS.includes(id), keep = (x: unknown) => (animals && this.targetId ? ['case', ['in', this.targetId, ['get', 'animals']], 1, x] : x);
      map.setPaintProperty(id, 'icon-opacity', (at ? keep(pale(HAZE[0], HAZE[1] - 20)) : 1) as never);
      map.setPaintProperty(id, 'text-opacity', (at ? keep(pale(HAZE[0], 105)) : 1) as never);
      map.setLayoutProperty(id, 'icon-size', (at ? ['interpolate', ['linear'], distance, 20, 1.3, HAZE[1], 0.7] : (styleSpec.layers.find((l) => l.id === id)!.layout as Record<string, unknown>)['icon-size']) as never);
    }
    for (const { markers } of this.signs.values()) for (const m of markers) { const { lng, lat } = m.getLngLat(); m.setOpacity(at && haversine(at, [lng, lat]) > HAZE[1] - 20 ? '0.35' : '1'); }
  }
  /** Glides frame by frame to the reported attitude, otherwise the map jitters with the sensors. */
  private fadedWhen = 0;
  private glide = () => {
    const { me, map } = this;
    if (!me) return;
    requestAnimationFrame(this.glide);
    const { lng, lat } = map.getCenter(), now = performance.now();
    if ((!this.fadedAt || haversine(this.fadedAt, [lng, lat]) > 8) && now - this.fadedWhen > 250) { this.fadedAt = [lng, lat]; this.fadedWhen = now; this.fadeSymbols(this.fadedAt); }
    if (this.buildings) map.getContainer().dataset.roof = this.buildings.openingAt([lng, lat]).toFixed(1);
    if (me.free) return;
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
    requestAnimationFrame(() => { if (this.me) return; this.map.resize(); this.map.fitBounds(b, { bearing: 0, pitch: 0, padding: points.length ? { top: 110, bottom: 40, left: 40, right: 75 } : 12, maxZoom: 18.5, animate: !quiet, duration: 600 }); });
  }
}
