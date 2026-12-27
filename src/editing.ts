// Correct places by dragging. Only loaded by the dev server and absent from the finished app.
import { LngLat, Marker, type Map as MapView } from 'maplibre-gl';
import type { Position } from 'geojson';
import facilitiesJson from '../data/facilities.json';
import mapJson from '../data/map.json';
import animalsJson from '../data/animals.json';
import { haversine, type Point } from './lib/geo.ts';
import { IMAGES } from './images.ts';
import { KINDS, ZONES, ICONS } from './zones.ts';
import './editing.css';

interface Spot { lat: number; lon: number; verified: boolean; hand?: boolean; fresh?: boolean; added?: boolean; suggestion?: boolean }
interface Animal { id: string; name: string; zone: string; hint: string; kind?: string; places?: Spot[]; viewpoints: Spot[] }
type Change = { places?: Spot[]; viewpoints?: Spot[]; verified?: boolean; back?: Pick<Animal, 'hint' | 'places' | 'viewpoints'> };

/** From this shift on, estimated viewpoints no longer fit the animal and are suggested anew. */
const REPROPOSE_M = 25;
/** Facilities have no enclosure that one could also view from elsewhere. */
const REPROPOSE_FACILITY_M = 3;

// Open aerial images of the state of Saxony, 20 cm per pixel. Use and derivation allowed with attribution.
const AERIAL = 'https://geodienste.sachsen.de/wms_geosn_dop-rgb/guest?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=sn_dop_020&STYLES=&SRS=EPSG:3857&BBOX={bbox-epsg-3857}&WIDTH=512&HEIGHT=512&FORMAT=image/jpeg';
/** Areas that would cover the aerial image. */
const AREAS = ['water', 'construction', 'building', 'plaza', 'plaza-border'];
const point = (s: Spot): Point => [s.lon, s.lat];
const spot = (m: Marker): Spot => { const { lng, lat } = m.getLngLat(); return { lat, lon: lng, verified: false, fresh: true }; };

const animals = new Map([
  ...animalsJson.animals as Animal[],
  ...(facilitiesJson.facilities as Omit<Animal, 'zone'>[]).map((e) => ({ ...e, zone: KINDS[e.kind!].zone })),
].map((t) => [t.id, t]));

/** Places from OSM for animals without places of their own, one entry per enclosure. */
function fromMap(id: string): Spot[] {
  type F = { geometry: { type: string; coordinates: unknown }; properties: { animals?: string[] } };
  return ([...mapJson.areas.features, ...mapJson.points.features] as unknown as F[]).flatMap(({ geometry: g, properties: p }) => {
    const i = p.animals?.indexOf(id) ?? -1;
    if (i < 0) return [];
    const ring = (g.type === 'Point' ? [g.coordinates] : (g.coordinates as Position[][])[0].slice(1)) as Position[];
    const [lon, lat] = [0, 1].map((k) => { const w = ring.map((q) => q[k]); return (Math.min(...w) + Math.max(...w)) / 2; });
    // Show several animals of one enclosure side by side, otherwise they could not be grabbed.
    return [{ lat, lon: lon + (i - (p.animals!.length - 1) / 2) * 0.00012, verified: false }];
  });
}

export function startEditing(map: MapView) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = '', text = '') => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    e.textContent = text;
    return e;
  };
  const open = el('button', 'places-open', 'Orte bearbeiten');
  open.type = 'button';
  const image = el('button', 'aerial', 'Luftbild');
  image.type = 'button';
  image.setAttribute('aria-pressed', 'false');
  const source = el('span', 'aerial-attribution', 'Luftbild: GeoSN, dl-de/by-2-0 · ');
  source.hidden = true;
  document.getElementById('attribution')!.prepend(source);
  image.onclick = () => {
    const on = source.hidden;
    source.hidden = !on;
    image.setAttribute('aria-pressed', String(on));
    if (!map.getSource('aerial')) {
      map.addSource('aerial', { type: 'raster', tiles: [AERIAL], tileSize: 512, maxzoom: 19 });
      map.addLayer({ id: 'aerial', type: 'raster', source: 'aerial' }, 'enclosure-border');
    }
    map.setLayoutProperty('aerial', 'visibility', on ? 'visible' : 'none');
    for (const f of AREAS) map.setLayoutProperty(f, 'visibility', on ? 'none' : 'visible');
    for (const w of ['path', 'path-border']) map.setPaintProperty(w, 'line-opacity', on ? 0.35 : 1);
  };
  const dev = el('div', 'dev');
  dev.append(image, open);
  document.getElementById('top-bar')!.append(dev);

  const panel = el('section', 'places-panel');
  panel.hidden = true;
  const choice = el('select', 'places-choice'), info = el('p', 'places-position'), message = el('p', 'places-message');
  choice.setAttribute('aria-label', 'Tier');
  message.setAttribute('role', 'status');
  choice.append(new Option('Tier oder Ort wählen', ''));
  for (const [name, matches] of [['Tiere', (t: Animal) => !t.kind], ['Orte', (t: Animal) => !!t.kind]] as const) {
    const g = el('optgroup');
    g.label = name;
    g.append(...[...animals.values()].filter(matches).sort((a, b) => a.name.localeCompare(b.name, 'de')).map((t) => new Option(t.name, t.id)));
    choice.append(g);
  }
  const checkbox = el('label', '', ' vor Ort geprüft'), verified = el('input', 'places-verified');
  verified.type = 'checkbox';
  checkbox.prepend(verified);
  const makeButton = (id: string, text: string, act: () => void) => { const b = el('button', id, text); b.type = 'button'; b.onclick = act; return b; };
  const addButton = makeButton('places-add', '+ Sichtpunkt', () => {
    const c = map.getCenter();
    // The new one is selected afterwards and can be dragged right away.
    selected = animal!.viewpoints.length;
    persist({ viewpoints: [...animal!.viewpoints, { lat: c.lat, lon: c.lng, verified: false, fresh: true, added: true }] });
  });
  const removeButton = makeButton('places-remove', '− Sichtpunkt', () => { persist({ viewpoints: animal!.viewpoints.filter((_, i) => i !== selected) }); });
  const undoButton = makeButton('places-undo', 'Rückgängig', () => {
    const v = history.pop();
    if (v) { choose(v.id); persist({ back: v }, false); }
  });
  const doneButton = makeButton('places-done', 'Fertig', async () => { await queue; location.reload(); });
  const buttonRow = el('div', 'places-buttons');
  addButton.title = 'Neuer Sichtpunkt in der Kartenmitte';
  removeButton.title = 'Angetippten Sichtpunkt löschen';
  buttonRow.append(addButton, removeButton, undoButton, checkbox, doneButton);
  panel.append(choice, info, buttonRow, message);
  document.querySelector('main')!.append(panel);

  let animal: Animal | null = null, selected = -1;
  let queue: Promise<void> = Promise.resolve();
  const history: Animal[] = [];
  const markers = new Map<string, Marker[]>();
  let viewpointPins: Marker[] = [];

  function pin(className: string, text: string, title: string, s: Spot, onTap: () => void, onDragged: (m: Marker, from: Point) => void) {
    const e = el('div');
    e.className = className;
    e.dataset.text = text;
    e.title = title;
    // If a viewpoint sits exactly on the animal, show it beside, so that both can be grabbed.
    const occluded = className === 'viewpoint-pin' && (animal!.places ?? fromMap(animal!.id)).some((o) => haversine(point(o), point(s)) < 2);
    const m = new Marker({ element: e, draggable: true, offset: occluded ? [26, -18] : [0, 0] }).setLngLat(point(s)).addTo(map);
    let from = m.getLngLat();
    e.addEventListener('click', (x) => { x.stopPropagation(); onTap(); });
    m.on('dragstart', () => { from = LngLat.convert(point(s)); });
    m.on('dragend', () => onDragged(m, [from.lng, from.lat]));
    return m;
  }

  function drawAnimal(t: Animal) {
    markers.get(t.id)?.forEach((m) => m.remove());
    if (t.id === 'gondwanaland') return;
    const places = t.places ?? fromMap(t.id);
    markers.set(t.id, places.map((s, i) => {
      const m = pin(t.kind ? 'place-pin square' : 'place-pin', t.kind ? KINDS[t.kind].icon : IMAGES[t.id] ? '' : ICONS[t.id] ?? '●', t.name, s, () => choose(t.id), (x, from) => {
        choose(t.id);
        const fresh = places.map((o, j) => (j === i ? spot(x) : o));
        const a: Change = { places: fresh };
        if (haversine(from, point(fresh[i])) > (t.kind ? REPROPOSE_FACILITY_M : REPROPOSE_M)) {
          // Only replace estimated viewpoints of this enclosure; verified ones and those of other enclosures stay.
          const nearest = (p: Point) => places.reduce((b, o, j) => (haversine(p, point(o)) < haversine(p, point(places[b])) ? j : b), 0);
          a.viewpoints = [...t.viewpoints.filter((q) => q.verified || nearest(point(q)) !== i), { ...fresh[i], suggestion: true }];
        }
        persist(a);
      });
      if (IMAGES[t.id]) m.getElement().style.background = `#fff url("${IMAGES[t.id]}") center / 78% no-repeat`;
      m.getElement().dataset.id = t.id;
      m.getElement().dataset.name = t.name;
      m.getElement().style.setProperty('--zone', ZONES[t.zone].strong);
      return m;
    }));
  }

  function drawSelection() {
    viewpointPins.forEach((m) => m.remove());
    viewpointPins = (animal?.viewpoints ?? []).map((s, i) => {
      const m = pin('viewpoint-pin', String(i + 1), `Sichtpunkt ${i + 1}`, s, () => { selected = i; drawSelection(); }, (x) => {
        selected = i;
        persist({ viewpoints: animal!.viewpoints.map((q, j) => (j === i ? spot(x) : q)) });
      });
      m.getElement().classList.toggle('selected', i === selected);
      return m;
    });
    for (const [id, ms] of markers) for (const m of ms) m.getElement().classList.toggle('selected', id === animal?.id);
    applyFilter();
    choice.value = animal?.id ?? '';
    const all = [...animal?.places ?? [], ...animal?.viewpoints ?? []];
    verified.disabled = !all.length;
    verified.checked = all.length > 0 && all.every((s) => s.verified);
    addButton.disabled = !animal;
    removeButton.disabled = selected < 0 || (animal?.viewpoints.length ?? 0) < 2;
    undoButton.disabled = !history.length;
    info.textContent = !animal ? 'Runde Abzeichen = Tiere. Orte blendest du links über die Symbole ein, sie sind eckig.'
      : animal.id === 'gondwanaland' ? 'Sichtpunkt 1 ist der Eingang der Halle.'
          : 'Nummern = Sichtpunkte, sie rasten auf dem nächsten Weg ein.';
  }

  /** Places appear according to the map's button bar, the chosen one always. */
  function applyFilter() {
    const on = new Set([...document.querySelectorAll<HTMLElement>('#groups [aria-pressed=true]')].map((b) => b.dataset.group));
    for (const [id, ms] of markers) { const t = animals.get(id)!; for (const m of ms) m.getElement().hidden = !!t.kind && !on.has(t.zone) && id !== animal?.id; }
  }

  function choose(id: string) {
    if (animal?.id !== id) selected = -1;
    animal = animals.get(id) ?? null;
    drawSelection();
  }

  function persist(a: Change, remember = true) {
    const { id } = animal!;
    const previous = animal!;
    message.className = '';
    message.textContent = 'Speichert …';
    // Accept nothing new until the answer arrives, otherwise the next change builds on an old state.
    document.body.classList.add('saving');
    panel.inert = true;
    queue = queue.then(async () => {
      try {
        const r = await fetch('/__place', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...a }) });
        const response = await r.text();
        if (!r.ok) throw new Error(response);
        const t = { ...JSON.parse(response) as Animal, zone: previous.zone };
        animals.set(id, t);
        if (remember) history.push(previous);
        message.textContent = `${t.name} gespeichert.`;
      } catch (f) {
        if (!remember) history.push(a.back as Animal);
        message.className = 'error';
        message.textContent = `Nicht gespeichert: ${(f as Error).message}`;
      }
      document.body.classList.remove('saving');
      panel.inert = false;
      selected = Math.min(selected, animals.get(id)!.viewpoints.length - 1);
      drawAnimal(animals.get(id)!);
      choose(id);
    });
  }

  choice.onchange = () => {
    choose(choice.value);
    const s = animal && (animal.places ?? fromMap(animal.id))[0];
    if (s) map.easeTo({ center: point(s), zoom: Math.max(map.getZoom(), 18) });
  };
  verified.onchange = () => persist({ verified: verified.checked });
  const onZoom = () => document.body.classList.toggle('places-names', map.getZoom() >= 17.3);

  open.onclick = () => {
    open.hidden = true;
    panel.hidden = false;
    document.body.classList.add('editing');
    for (const l of map.getStyle().layers) if (/^(animal-|places-|route|connectors)/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none');
    for (const t of animals.values()) drawAnimal(t);
    document.getElementById('groups')!.addEventListener('click', applyFilter);
    map.on('zoom', onZoom);
    onZoom();
    drawSelection();
    // The panel is taller than the normal one: fit the whole zoo again.
    document.getElementById('overview')!.click();
  };
}
