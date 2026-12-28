// Stand-in for MapLibre: keeps the state of the camera and layers and draws nothing.
export class LngLat {
  constructor(lng, lat) { this.lng = lng; this.lat = lat; }
  toArray() { return [this.lng, this.lat]; }
  static convert(p) { return p instanceof LngLat ? p : Array.isArray(p) ? new LngLat(...p) : new LngLat(p.lng, p.lat); }
}
export class LngLatBounds {
  box = [Infinity, Infinity, -Infinity, -Infinity];
  extend(p) { const [x, y] = LngLat.convert(p).toArray(), b = this.box; this.box = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)]; return this; }
  toArray() { const [w, s, e, n] = this.box; return [[w, s], [e, n]]; }
}
export let workerUrl = '';
export const setWorkerUrl = (u) => { workerUrl = u; };

class Emitter {
  #listeners = [];
  on(name, layers, act = layers) { this.#listeners.push({ name, act }); return this; }
  once(name, act) { this.#listeners.push({ name, act, once: true }); return this; }
  emit(name, event = {}) {
    const hit = this.#listeners.filter((l) => l.name === name);
    this.#listeners = this.#listeners.filter((l) => !(l.name === name && l.once));
    for (const l of hit) l.act(event);
  }
}
const toggle = () => ({ on: true, enable() { this.on = true; }, disable() { this.on = false; }, enableRotation() { this.on = true; }, disableRotation() { this.on = false; } });

/** All maps created so far, for the tests. */
export const maps = [];
export class Map extends Emitter {
  images = new globalThis.Map(); features = []; calls = [];
  dragRotate = toggle(); touchPitch = toggle(); touchZoomRotate = toggle(); keyboard = toggle();
  constructor(options) {
    super();
    if (Map.broken) throw new Error('No WebGL');
    this.options = options;
    this.layers = structuredClone(options.style.layers);
    this.sources = structuredClone(options.style.sources);
    const [[w, s], [e, n]] = options.bounds.toArray();
    this.camera = { center: new LngLat((w + e) / 2, (s + n) / 2), zoom: 15, bearing: 0, pitch: 0, padding: { top: 0, bottom: 0, left: 0, right: 0 } };
    this.box = document.createElement('div');
    this.canvas = document.createElement('canvas');
    this.box.append(this.canvas);
    options.container.append(this.box);
    maps.push(this);
  }
  /** What a real map reports once style and tiles are there. */
  finish() { this.emit('style.load'); this.emit('load'); }
  addImage(id, image) { this.images.set(id, image); }
  getContainer() { return this.options.container; }
  getCanvasContainer() { return this.box; }
  getCanvas() { return this.canvas; }
  getCenter() { return this.camera.center; }
  getZoom() { return this.camera.zoom; }
  getBearing() { return this.camera.bearing; }
  getPitch() { return this.camera.pitch; }
  getPadding() { return this.camera.padding; }
  cameraForBounds() { return { zoom: 15 }; }
  #move(name, { center, zoom, bearing, pitch, padding }) {
    this.calls.push(name);
    const c = this.camera;
    if (center) c.center = LngLat.convert(center);
    if (zoom !== undefined) c.zoom = zoom;
    if (bearing !== undefined) c.bearing = bearing;
    if (pitch !== undefined) c.pitch = pitch;
    if (typeof padding === 'object') c.padding = padding;
    for (const e of ['zoom', 'rotate', 'pitch', 'moveend']) this.emit(e);
  }
  jumpTo(o) { this.#move('jumpTo', o); }
  easeTo(o) { this.lastEase = o; this.#move('easeTo', o); }
  fitBounds(bounds, o) { this.lastFit = { bounds, ...o }; this.#move('fitBounds', { bearing: o.bearing, pitch: o.pitch }); }
  stop() { this.calls.push('stop'); }
  resize() { this.calls.push('resize'); }
  project() { return this.projected ?? { x: 200, y: 300 }; }
  unproject([x, y]) { return new LngLat(12.37 + x / 1e6, 51.35 + y / 1e6); }
  queryRenderedFeatures() { return this.features; }
  getStyle() { return { layers: this.layers }; }
  getLayer(id) { return this.layers.find((l) => l.id === id); }
  #known(id) { const l = this.getLayer(id); if (!l) throw new Error(`No layer ${id}`); return l; }
  addLayer(l, before) { if (before) this.#known(before); this.layers.splice(before ? this.layers.findIndex((x) => x.id === before) : this.layers.length, 0, l); }
  removeLayer(id) { this.#known(id); this.layers = this.layers.filter((l) => l.id !== id); }
  moveLayer(id, before) { const l = this.#known(id); this.#known(before); this.removeLayer(id); this.addLayer(l, before); }
  setPaintProperty(id, k, v) { (this.#known(id).paint ??= {})[k] = v; }
  setLayoutProperty(id, k, v) { (this.#known(id).layout ??= {})[k] = v; }
  setFilter(id, f) { this.#known(id).filter = f; }
  addSource(id, s) { this.sources[id] = s; }
  getSource(id) { const s = this.sources[id]; return s && { setData: (d) => { s.data = d; } }; }
  setSky(s) { this.sky = s; }
}
export class Marker extends Emitter {
  constructor(options = {}) { super(); this.options = options; this.element = options.element ?? document.createElement('div'); this.element.classList.add('maplibregl-marker'); }
  setLngLat(p) { this.at = LngLat.convert(p); return this; }
  getLngLat() { return this.at; }
  getElement() { return this.element; }
  addTo(map) { map.box.append(this.element); this.element.setAttribute('aria-label', 'Map marker'); return this; }
  remove() { this.element.remove(); return this; }
  setOpacity(o) { this.element.style.opacity = o; return this; }
}
