import { haversine, inRing, projectPoint, intersection, toMetres } from '../../src/lib/geo.ts';
import { onPlaza, hasLineOfSight } from '../../src/lib/plaza.ts';

export const ENTRANCE = 2419480991; // entrance=main at the main entrance
export const EXIT = 3983731742; // turnstile exit=yes
export const SHOP_EXIT = 3097882938; // door of the zoo shop, entrance=exit
export const GONDWANALAND = 760560327;

const CORRECTION_TOLERANCE_M = 2;
const JOIN_M = 5;
const FIELDS = ['stairs', 'indoor', 'oneWay', 'blocked', 'seasonal', 'surfaceGrade'];
const SURFACES = ['firm', 'gravel', 'rough', 'unsuitable', 'unknown'];

/** How well a path rolls with a wheelchair or pushchair, judged by OSM only. Slopes are hardly recorded there. */
export function surfaceGrade(t) {
  if (t['bridge:structure'] === 'simple-suspension' || t.wheelchair === 'no') return 'unsuitable';
  if (/^(woodchips|sett|cobblestone|unhewn_cobblestone|grass|grass_paver|sand|earth|dirt|ground|mud|pebblestone)$/.test(t.surface) || /^(bad|very_bad|horrible)$/.test(t.smoothness)) return 'rough';
  if (/^(gravel|fine_gravel|unpaved)$/.test(t.surface)) return 'gravel';
  return t.surface ? 'firm' : 'unknown';
}

/** Edge attributes of a path from its OSM tags. oneWay: 0 = both, 1 = in drawing direction, -1 = against it. */
export function attribute(w, { emergencyExits = new Set() } = {}) {
  const t = w.tags;
  let reason = null;
  if (w.accessClass === 'blocked') reason = 'closed to visitors according to OSM';
  else if (w.accessClass === 'doubtful') reason = 'visitor access unclear';
  else if (w.parts.some((s) => emergencyExits.has(s.a) || emergencyExits.has(s.b))) reason = 'emergency exit';
  const direction = t['oneway:foot'] ?? t.oneway;
  return {
    stairs: t.highway === 'steps',
    indoor: t.indoor === 'yes' || t.tunnel === 'building_passage' || (t.tunnel === 'yes' && t.level !== undefined),
    oneWay: direction === 'yes' ? 1 : direction === '-1' ? -1 : 0,
    blocked: reason !== null,
    seasonal: false,
    surfaceGrade: surfaceGrade(t),
    ...(reason && { reason }),
  };
}

const centre = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Gives two paths on the same level a vertex at every intersection without a shared point. */
function connect(v, w, name) {
  if ((v.tags.layer ?? '0') !== (w.tags.layer ?? '0')) return;
  let n = 0;
  for (let i = 0; i < w.parts.length; i++) for (let j = 0; j < v.parts.length; j++) {
    const s = w.parts[i], r = v.parts[j];
    if ([r.a, r.b].includes(s.a) || [r.a, r.b].includes(s.b)) continue;
    const t = intersection(s.pa, s.pb, r.pa, r.pb);
    if (t === null) continue;
    const c = [s.pa[0] + t * (s.pb[0] - s.pa[0]), s.pa[1] + t * (s.pb[1] - s.pa[1])];
    const near = (x) => [[x.a, x.pa], [x.b, x.pb]].find(([, p]) => haversine(p, c) < 0.3);
    const [ws, rs] = [near(s), near(r)];
    if (ws && rs) continue;
    const [id, p] = ws ?? rs ?? [`${name}-${n++}`, c];
    const parts = (x) => [{ ...x, b: id, pb: p, m: haversine(x.pa, p) }, { ...x, a: id, pa: p, m: haversine(p, x.pb) }];
    if (!rs) v.parts.splice(j, 1, ...parts(r));
    if (!ws) { w.parts.splice(i, 1, ...parts(s)); j = -1; }
  }
}

/** Reflex corners of an outline. Only there and at accesses can a shortest path across the plaza bend. */
export function reflexCorners(ring) {
  const p = ring.slice(0, -1).map((r) => ({ id: r.id, m: toMetres(r.c) })), n = p.length;
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  const signedArea = p.reduce((x, { m }, i) => { const q = p[(i + 1) % n].m; return x + m[0] * q[1] - q[0] * m[1]; }, 0);
  return p.filter(({ m }, i) => turn(p[(i + n - 1) % n].m, m, p[(i + 1) % n].m) * Math.sign(signedArea) < 0).map((x) => x.id);
}

/** Cross links over a plaza: straight lines between all accesses and corners that see each other. */
export function crossLinks(ring, accesses, obstacles = [], inner = []) {
  const pos = new Map([...ring, ...inner].map((r) => [r.id, r.c])), corners = [...new Set([...accesses, ...inner.map((r) => r.id), ...reflexCorners(ring)])];
  const outline = new Set(ring.flatMap((r, i) => (i ? [`${ring[i - 1].id}|${r.id}`, `${r.id}|${ring[i - 1].id}`] : [])));
  const plaza = { ring: ring.map((r) => r.c), obstacles }, across = [];
  // A shortest path only bends at a corner if the line grazes it: both neighbours of the corner lie on the same side.
  const neighbours = new Map();
  for (const r of [plaza.ring, ...obstacles]) r.slice(1).forEach((c, i) => neighbours.set(c.join(), [r[i], r[i + 2] ?? r[1]].map(toMetres)));
  const free = new Set([...accesses, ...inner.filter((r) => !r.corner).map((r) => r.id)]);
  const grazes = (a, b) => {
    const n = neighbours.get(pos.get(a).join());
    if (free.has(a) || !n) return true;
    const [p, q] = [a, b].map((x) => toMetres(pos.get(x))), l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [s, t] = n.map((m) => ((q[0] - p[0]) * (m[1] - p[1]) - (q[1] - p[1]) * (m[0] - p[0])) / l);
    return s * t >= 0 || Math.min(Math.abs(s), Math.abs(t)) < 0.1;
  };
  corners.forEach((a, i) => corners.slice(i + 1).forEach((b) => {
    if (grazes(a, b) && grazes(b, a) && !outline.has(`${a}|${b}`) && haversine(pos.get(a), pos.get(b)) > 0.01 && hasLineOfSight(pos.get(a), pos.get(b), plaza)) across.push([a, b]);
  }));
  return across;
}

/** Inserts a vertex at the nearest spot of the network and returns it. */
function joinToNetwork(paths, p, name) {
  let b = { offset: Infinity };
  for (const w of paths) w.parts.forEach((s, i) => {
    const pr = projectPoint(p, s.pa, s.pb);
    if (pr.offset < b.offset) b = { ...pr, w, s, i };
  });
  if (b.offset > JOIN_M) return null;
  if (haversine(b.point, b.s.pa) < 0.5) return { id: b.s.a, c: b.s.pa };
  if (haversine(b.point, b.s.pb) < 0.5) return { id: b.s.b, c: b.s.pb };
  const fresh = { id: name, c: b.point };
  const { s } = b;
  b.w.parts.splice(b.i, 1,
    { ...s, b: name, pb: b.point, m: haversine(s.pa, b.point) },
    { ...s, a: name, pa: b.point, m: haversine(b.point, s.pb) });
  return fresh;
}

/**
 * Applies data/corrections.geojson. Matching uses the geometry, not way ids:
 * OSM editors split ways, and a closure must not vanish silently when they do.
 */
export function applyCorrections(paths, corrections) {
  corrections.features.forEach((f, index) => {
    const p = f.properties ?? {};
    const where = `Correction ${index + 1} (${p.hint ?? 'without hint'})`;
    if (!p.hint) throw new Error(`${where}: "hint" is missing`);
    if (f.geometry?.type !== 'LineString' || f.geometry.coordinates.length < 2) throw new Error(`${where}: LineString expected`);
    const values = Object.fromEntries(FIELDS.filter((k) => k in p).map((k) => [k, p[k]]));
    for (const [k, v] of Object.entries(values)) {
      if (k === 'surfaceGrade' ? !SURFACES.includes(v) : k === 'oneWay' ? ![0, 1, -1].includes(v) : typeof v !== 'boolean') throw new Error(`${where}: invalid value for ${k}`);
    }
    const c = f.geometry.coordinates;
    if (p.action === 'new') {
      const ends = [c[0], c.at(-1)].map((q, i) => joinToNetwork(paths, q, `k${index + 1}:${i}`));
      if (!ends[0] && !ends[1]) throw new Error(`${where}: neither end lies within ${JOIN_M} m of the path network`);
      const points = c.map((q, i) => ({ id: `k${index + 1}:p${i}`, c: q }));
      if (ends[0]) points[0] = ends[0];
      if (ends[1]) points[points.length - 1] = ends[1];
      const w = { ref: `correction/${index + 1}`, tags: {}, parts: [], attr: { stairs: false, indoor: false, oneWay: 0, blocked: false, seasonal: false, surfaceGrade: 'unknown', ...values } };
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        const m = haversine(a.c, b.c);
        if (m > 0.01) w.parts.push({ a: a.id, b: b.id, pa: a.c, pb: b.c, m, attr: w.attr });
      }
      paths.push(w);
    } else if (p.action === 'change') {
      if (!Object.keys(values).length) throw new Error(`${where}: no attributes given`);
      const near = (q) => c.some((x, i) => i && projectPoint(q, c[i - 1], x).offset <= CORRECTION_TOLERANCE_M);
      let hits = 0;
      for (const w of paths) for (const s of w.parts) {
        if (!near(s.pa) || !near(s.pb) || !near(centre(s.pa, s.pb))) continue;
        // One-way applies in the direction of the drawn correction, not of the OSM way.
        const own = { ...values };
        if (values.oneWay) {
          const snap = (q) => {
            let path = 0, best = { offset: Infinity, m: 0 };
            for (let i = 1; i < c.length; i++) {
              const pr = projectPoint(q, c[i - 1], c[i]), m = haversine(c[i - 1], c[i]);
              if (pr.offset < best.offset) best = { offset: pr.offset, m: path + pr.t * m };
              path += m;
            }
            return best.m;
          };
          if (snap(s.pb) < snap(s.pa)) own.oneWay = -values.oneWay;
        }
        s.attr = { ...s.attr, ...own };
        if ('blocked' in values) { if (values.blocked) s.attr.reason = p.hint; else delete s.attr.reason; }
        hits++;
      }
      if (!hits) throw new Error(`${where}: matches no path. Has the OSM geometry changed?`);
    } else throw new Error(`${where}: action must be "new" or "change"`);
  });
}

/** Clipped paths -> vertices (crossings, path ends) and edges with full geometry. */
export function buildGraph(rawPaths, { corrections = { features: [] }, emergencyExits, obstacles = [], halls = [], entranceId = ENTRANCE, exit = EXIT } = {}) {
  const paths = rawPaths.map((w) => {
    const attr = attribute(w, { emergencyExits });
    return { ...w, parts: w.parts.map((s) => ({ ...s, attr: { ...attr, indoor: attr.indoor || halls.some((h) => inRing(centre(s.pa, s.pb), h)) } })) };
  });

  const plazas = [];
  for (const plaza of paths.filter((w) => w.areaFeature)) {
    const isClosed = plaza.parts.every((s, i) => !i || s.a === plaza.parts[i - 1].b) && plaza.parts.at(-1).b === plaza.parts[0].a;
    const openPaths = paths.filter((w) => !w.areaFeature && !w.across && w.accessClass !== 'blocked');
    openPaths.forEach((w) => connect(plaza, w, `${plaza.ref}/border-${w.ref}`));
    if (!isClosed) continue; // cut off at the zoo boundary, the outline is enough
    const ring = [{ id: plaza.parts[0].a, c: plaza.parts[0].pa }, ...plaza.parts.map((s) => ({ id: s.b, c: s.pb }))];
    const others = new Set(paths.filter((w) => w !== plaza && !w.across).flatMap((w) => w.parts.flatMap((s) => [s.a, s.b])));
    const accesses = [...new Set(ring.map((r) => r.id))].filter((id) => others.has(id));
    const outline = ring.map((r) => r.c);
    const plazaObstacles = obstacles.filter((h) => h.some((p) => inRing(p, outline)) || h.some((p, i) => i && outline.some((q, j) => j && intersection(h[i - 1], p, outline[j - 1], q) !== null)));
    // Paths can also branch off in the middle of the plaza.
    const level = plaza.tags.layer ?? '0', ends = new Set(paths.filter((w) => !w.areaFeature && !w.across).flatMap((w) => [w.parts[0].a, w.parts.at(-1).b]));
    const inner = [...new Map(openPaths.filter((w) => (w.tags.layer ?? '0') === level).flatMap((w) => w.parts.flatMap((s) => [[s.a, s.pa], [s.b, s.pb]]))
      // Around a flower bed or basin the way leads via its corners.
      .concat(plazaObstacles.flatMap((h, i) => h.slice(1).map((c, j) => [`${plaza.ref}/corner${i}-${j}`, c])).filter(([, c]) => outline.every((q, i) => !i || projectPoint(c, outline[i - 1], q).offset > 0.5)))
      .filter(([id, c]) => (id.toString().includes('/corner') ? inRing(c, outline) : ends.has(id)) && !ring.some((r) => r.id === id) && (id.toString().includes('/corner') || onPlaza(c, { ring: outline, obstacles: plazaObstacles })))).entries()].map(([id, c]) => ({ id, c, corner: String(id).includes('/corner') }));
    const pos = new Map([...ring, ...inner].map((r) => [r.id, r.c]));
    if (plaza.accessClass !== 'blocked') plazas.push({ layer: level, vertices: [...new Set([...accesses, ...inner.map((r) => r.id), ...reflexCorners(ring)])].map(String), ring: outline, obstacles: plazaObstacles });
    const across = crossLinks(ring, accesses, plazaObstacles, inner).map(([a, b], i) => ({
      ref: `${plaza.ref}/cross${i}`, tags: plaza.tags, across: true,
      parts: [{ a, b, pa: pos.get(a), pb: pos.get(b), m: haversine(pos.get(a), pos.get(b)), attr: { ...plaza.parts[0].attr } }],
    }));
    paths.push(...across);
  }
  applyCorrections(paths, corrections);

  // Vertices: ends, points shared by several ways, points where attributes change
  const touches = new Map();
  const touch = (k, i, end) => {
    if (!touches.has(k)) touches.set(k, { paths: new Set(), end: false, count: 0 });
    const e = touches.get(k); e.paths.add(i); e.count++; e.end ||= end;
  };
  paths.forEach((w, i) => w.parts.forEach((s, j) => {
    const previous = w.parts[j - 1], next = w.parts[j + 1];
    const sameAttributes = (x) => x && JSON.stringify(x.attr) === JSON.stringify(s.attr);
    touch(s.a, i, !(previous?.b === s.a && sameAttributes(previous)));
    touch(s.b, i, !(next?.a === s.b && sameAttributes(next)));
  }));
  // Always include plaza corners, even without a cross link: whoever stands on the plaza must be able to turn there.
  const plazaCorners = new Set(plazas.flatMap((p) => p.vertices));
  const isVertex = (k) => k === entranceId || k === exit || plazaCorners.has(String(k)) || touches.get(k).end || touches.get(k).paths.size > 1 || touches.get(k).count > 2;

  const edges = [];
  for (const w of paths) {
    let run = null, n = 0;
    for (const s of w.parts) {
      if (!run) run = { from: s.a, geometry: [s.pa], m: 0, attr: s.attr };
      run.geometry.push(s.pb); run.m += s.m;
      if (!isVertex(s.b)) continue;
      edges.push({ id: `${w.ref}#${n++}`, from: String(run.from), to: String(s.b), length: run.m, ...run.attr, geometry: run.geometry, layer: w.tags.layer ?? '0' });
      run = null;
    }
  }

  // Only what is connected to the entrance; paths behind closures count as blocked too.
  const reachable = (ks) => {
    const g = new Map();
    for (const k of ks) for (const [x, y] of [[k.from, k.to], [k.to, k.from]]) g.set(x, [...(g.get(x) ?? []), y]);
    const reached = new Set([String(entranceId)]), stack = [String(entranceId)];
    while (stack.length) for (const y of g.get(stack.pop()) ?? []) if (!reached.has(y)) { reached.add(y); stack.push(y); }
    return reached;
  };
  const isOpen = reachable(edges.filter((k) => !k.blocked));
  const discarded = [], kept = [];
  // Service paths (blocked according to OSM) are left out entirely, the other closures stay visible as edges.
  const withoutService = edges.filter((k) => k.reason !== 'closed to visitors according to OSM');
  const connected = reachable(withoutService);
  for (const k of withoutService) {
    if (!connected.has(k.from)) { discarded.push(k); continue; }
    if (!k.blocked && !isOpen.has(k.from)) { k.blocked = true; k.reason = 'only reachable via blocked paths'; }
    kept.push(k);
  }
  const rounded = (x) => +x.toFixed(7);
  const vertices = {};
  for (const k of kept) {
    k.geometry = k.geometry.map((p) => p.map(rounded));
    k.length = +k.geometry.reduce((x, p, i) => (i ? x + haversine(k.geometry[i - 1], p) : 0), 0).toFixed(2);
    vertices[k.from] = k.geometry[0];
    vertices[k.to] = k.geometry.at(-1);
  }
  // Edges on a plaza refer to it: from there it is a straight line to every visible corner at runtime.
  const flat = plazas.map(({ layer, ...p }) => ({ ...p, ring: p.ring.map((q) => q.map(rounded)), obstacles: p.obstacles.map((h) => h.map((q) => q.map(rounded))), vertices: p.vertices.filter((k) => vertices[k]) }));
  for (const k of kept) {
    const { layer } = k, i = k.geometry.length >> 1, m = centre(k.geometry[i - 1], k.geometry[i]);
    delete k.layer;
    // The outline belongs to it too, its midpoint lies exactly on the border.
    const index = plazas.findIndex((p, j) => p.layer === layer && (onPlaza(m, flat[j]) || [flat[j].ring, ...flat[j].obstacles].some((r) => r.some((q, l) => l && projectPoint(m, r[l - 1], q).offset < 0.1))));
    if (index >= 0 && !k.blocked) k.plaza = index;
  }
  return { vertices, edges: kept, plazas: flat, discarded };
}

/** Vertices that can be reached from start (respecting one-way). backwards: from where start can be reached. */
export function walkable(graph, start, { backwards = false } = {}) {
  const g = new Map(), add = (a, b) => g.set(a, [...(g.get(a) ?? []), b]);
  for (const k of graph.edges) {
    if (k.blocked) continue;
    const r = backwards ? -k.oneWay : k.oneWay;
    if (r !== -1) add(k.from, k.to);
    if (r !== 1) add(k.to, k.from);
  }
  const reached = new Set([String(start)]), stack = [String(start)];
  while (stack.length) for (const y of g.get(stack.pop()) ?? []) if (!reached.has(y)) { reached.add(y); stack.push(y); }
  return reached;
}

/** Nearest open edge to a point. */
export function nearestEdge(graph, p, filter = () => true) {
  let b = { offset: Infinity };
  for (const k of graph.edges) {
    if (k.blocked || !filter(k)) continue;
    for (let i = 1; i < k.geometry.length; i++) {
      const pr = projectPoint(p, k.geometry[i - 1], k.geometry[i]);
      if (pr.offset < b.offset) b = { ...pr, edge: k, piece: i - 1 };
    }
  }
  return b;
}
