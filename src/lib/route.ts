import { haversine, projectPoint, type Point } from './geo.ts';
import { onPlaza, hasLineOfSight, type Plaza } from './plaza.ts';

export interface Edge {
  id: string;
  from: string;
  to: string;
  length: number;
  stairs: boolean;
  indoor: boolean;
  /** 0 = both directions, 1 = only from → to, -1 = only to → from */
  oneWay: number;
  blocked: boolean;
  seasonal: boolean;
  /** If absent, the path counts as firm. */
  surfaceGrade?: 'firm' | 'gravel' | 'rough' | 'unsuitable' | 'unknown';
  geometry: Point[];
  /** Number of the plaza the edge lies on. */
  plaza?: number;
}
export interface Graph { vertices: Record<string, Point>; edges: Edge[]; plazas?: Plaza[] }

/** Position on an edge: `m` metres from `from`, `offset` metres beside the path.
 * plaza: from there one can also go straight to every visible corner. In the middle of it (inside) the edge is irrelevant. */
export interface Snap { edge: Edge; m: number; point: Point; offset: number; plaza?: { plaza: Plaza; rays: Edge[]; inside: boolean } }
export interface Route { metres: number; geometry: Point[]; stairways: number; rough: number; unknown: number; start: number; target: number }
/** stepFree: for wheelchairs and pushchairs. No stairs or suspension bridges, rough paths only if there is hardly another way. */
export interface Options { stepFree?: boolean }

export const usable = (k: Edge, o: Options = {}) => !k.blocked && !(o.stepFree && (k.stairs || k.surfaceGrade === 'unsuitable'));
/** Detour factor: in step-free mode 100 m of rough path count like 400 m of firm path. */
const DETOUR_FACTOR: Record<string, number> = { gravel: 1.3, unknown: 1.3, rough: 4 };
const factor = (k: Edge, o: Options) => (o.stepFree && DETOUR_FACTOR[k.surfaceGrade ?? ''] || 1);

/**
 * Projects a point onto the nearest usable edge.
 * indoorPenalty: metres by which indoor paths are rated worse. GPS cannot tell tunnels from the
 * paths above them; in doubt the outdoor path counts.
 */
export function snapToEdge(graph: Graph, p: Point, o: Options & { max: number; indoorPenalty?: number }): Snap | null {
  let best: Snap | null = null, value = Infinity;
  for (const edge of graph.edges) {
    if (!usable(edge, o)) continue;
    let end = 0;
    for (let i = 1; i < edge.geometry.length; i++) {
      const [a, b] = [edge.geometry[i - 1], edge.geometry[i]];
      const piece = haversine(a, b), pr = projectPoint(p, a, b);
      const w = pr.offset + (edge.indoor ? (o.indoorPenalty ?? 0) : 0);
      if (pr.offset <= o.max && w < value) {
        value = w;
        best = { edge, m: Math.min(end + pr.t * piece, edge.length), point: pr.point, offset: pr.offset };
      }
      end += piece;
    }
  }
  const plaza = best?.edge.plaza === undefined ? undefined : graph.plazas?.[best.edge.plaza];
  if (!best || !plaza) return best;
  const inside = onPlaza(p, plaza), place = inside ? p : best.point, { edge } = best;
  const rays = plaza.vertices.filter((k) => hasLineOfSight(place, graph.vertices[k], plaza)).map((k) => straight(edge, place, graph.vertices[k], k));
  if (!rays.length) return best;
  return { ...best, ...(inside ? { point: p, offset: 0 } : {}), plaza: { plaza, rays, inside } };
}

/** Straight line across a plaza, with the surface of the edge beside it. */
const straight = (k: Edge, a: Point, b: Point, to = ''): Edge => ({ ...k, id: 'plaza', from: '', to, length: haversine(a, b), oneWay: 0, stairs: false, geometry: [a, b] });
/** Directly from snap to snap on the same plaza. */
const direct = (s: Snap, z: Snap): Edge | null =>
  s.plaza && z.plaza && s.plaza.plaza === z.plaza.plaza && hasLineOfSight(s.point, z.point, s.plaza.plaza) ? straight(s.edge, s.point, z.point) : null;

/** Geometry of an edge between two snaps, in reverse if end < begin. */
function subLine(k: Edge, begin: number, end: number): Point[] {
  if (end < begin) return subLine(k, end, begin).reverse();
  const points: Point[] = [];
  let path = 0;
  for (let i = 1; i < k.geometry.length; i++) {
    const [a, b] = [k.geometry[i - 1], k.geometry[i]];
    const m = haversine(a, b);
    const pointAt = (x: number): Point => { const t = m ? (x - path) / m : 0; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; };
    const isLast = i === k.geometry.length - 1;
    if (!points.length && begin <= path + m + (isLast ? 1 : 0)) points.push(pointAt(Math.min(begin, path + m)));
    if (points.length) {
      if (end <= path + m || isLast) { points.push(pointAt(Math.min(end, path + m))); break; }
      points.push(b);
    }
    path += m;
  }
  return points;
}

class Heap {
  private h: [number, string][] = [];
  get empty() { return this.h.length === 0; }
  push(e: [number, string]) {
    const h = this.h;
    let i = h.push(e) - 1;
    while (i > 0) {
      const v = (i - 1) >> 1;
      if (h[v][0] <= h[i][0]) break;
      [h[v], h[i]] = [h[i], h[v]];
      i = v;
    }
  }
  pop(): [number, string] {
    const h = this.h, first = h[0], tail = h.pop()!;
    if (h.length) {
      h[0] = tail;
      for (let i = 0; ;) {
        let k = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < h.length && h[c][0] < h[k][0]) k = c;
        if (k === i) break;
        [h[k], h[i]] = [h[i], h[k]];
        i = k;
      }
    }
    return first;
  }
}

/**
 * Shortest route between any start and target snaps (Dijkstra with several sources
 * and sinks). The snaps split their edge arithmetically, the graph stays unchanged.
 * The offset beside the path counts too, so that a remote viewpoint does not win.
 */
export function findRoute(graph: Graph, starts: Snap[], targets: Snap[], o: Options = {}): Route | null {
  const forward = (k: Edge) => k.oneWay !== -1, backward = (k: Edge) => k.oneWay !== 1;
  const neighbours = new Map<string, { edge: Edge; to: string }[]>();
  const add = (a: string, edge: Edge, to: string) => {
    const l = neighbours.get(a);
    if (l) l.push({ edge, to }); else neighbours.set(a, [{ edge, to }]);
  };
  for (const k of graph.edges) if (usable(k, o)) {
    if (forward(k)) add(k.from, k, k.to);
    if (backward(k)) add(k.to, k, k.from);
  }

  type Step = { edge: Edge; begin: number; end: number; previous: string | null; start: number };
  const dist = new Map<string, number>(), via = new Map<string, Step>();
  const queue = new Heap();
  const better = (n: string, d: number, s: Step) => {
    if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); via.set(n, s); queue.push([d, n]); }
  };
  let best: { d: number; last: Step; target: number } | null = null;
  const done = (d: number, last: Step, target: number) => { if (!best || d < best.d) best = { d, last, target }; };

  starts.forEach((s, i) => {
    if (!usable(s.edge, o)) return;
    const k = s.edge, f = factor(k, o);
    if (!s.plaza?.inside) {
      if (forward(k)) better(k.to, s.offset + (k.length - s.m) * f, { edge: k, begin: s.m, end: k.length, previous: null, start: i });
      if (backward(k)) better(k.from, s.offset + s.m * f, { edge: k, begin: s.m, end: 0, previous: null, start: i });
    }
    for (const g of s.plaza?.rays ?? []) better(g.to, s.offset + g.length * f, { edge: g, begin: 0, end: g.length, previous: null, start: i });
    // Start and target on the same edge: direct, provided the direction is allowed.
    targets.forEach((z, j) => {
      const g = usable(z.edge, o) ? direct(s, z) : null;
      if (g) done(s.offset + g.length * f + z.offset, { edge: g, begin: 0, end: g.length, previous: null, start: i }, j);
      if (s.plaza?.inside || z.plaza?.inside) return;
      if (z.edge !== k || !(z.m >= s.m ? forward(k) || z.m === s.m : backward(k))) return;
      done(s.offset + Math.abs(z.m - s.m) * f + z.offset, { edge: k, begin: s.m, end: z.m, previous: null, start: i }, j);
    });
  });

  const ends = new Map<string, { z: Snap; j: number; begin: number; end: number; edge: Edge }[]>();
  targets.forEach((z, j) => {
    if (!usable(z.edge, o)) return;
    const addEnd = (n: string, begin: number, end = z.m, edge = z.edge) => ends.set(n, [...(ends.get(n) ?? []), { z, j, begin, end, edge }]);
    for (const g of z.plaza?.rays ?? []) addEnd(g.to, g.length, 0, g);
    if (z.plaza?.inside) return;
    if (forward(z.edge)) addEnd(z.edge.from, 0);
    if (backward(z.edge)) addEnd(z.edge.to, z.edge.length);
  });

  while (!queue.empty) {
    const [d, n] = queue.pop();
    if (d > dist.get(n)!) continue;
    if (best && d >= (best as { d: number }).d) break;
    const start = via.get(n)!.start;
    for (const { z, j, begin, end, edge } of ends.get(n) ?? []) {
      done(d + Math.abs(end - begin) * factor(edge, o) + z.offset, { edge, begin, end, previous: n, start }, j);
    }
    for (const { edge, to } of neighbours.get(n) ?? []) {
      const forwards = to === edge.to && n === edge.from;
      better(to, d + edge.length * factor(edge, o), { edge, begin: forwards ? 0 : edge.length, end: forwards ? edge.length : 0, previous: n, start });
    }
  }
  if (!best) return null;

  const { last, target } = best as { d: number; last: Step; target: number };
  const steps: Step[] = [];
  for (let s: Step | undefined = last; s; s = s.previous === null ? undefined : via.get(s.previous)) steps.unshift(s);
  const geometry: Point[] = [];
  for (const s of steps) for (const p of subLine(s.edge, s.begin, s.end)) {
    const l = geometry.at(-1);
    if (!l || haversine(l, p) > 0.01) geometry.push(p);
  }
  const stairways = steps.filter((s) => s.edge.stairs && Math.abs(s.end - s.begin) > 0.1).length;
  const metres = (f: (k: Edge) => boolean) => steps.reduce((x, s) => (f(s.edge) ? x + Math.abs(s.end - s.begin) : x), 0);
  return {
    metres: metres(() => true) + starts[last.start].offset + targets[target].offset, geometry, stairways,
    rough: metres((k) => k.surfaceGrade === 'rough'), unknown: metres((k) => k.surfaceGrade === 'unknown'), start: last.start, target,
  };
}

/** value: length including the detour factor, which decides. metres: actual length. */
export interface Offset { value: number; metres: number }
/** Paths from one snap to any number of others in a single search. Same measure as findRoute(). */
export function pathsFrom(graph: Graph, s: Snap, o: Options = {}): (z: Snap) => Offset | null {
  const forward = (k: Edge) => k.oneWay !== -1, backward = (k: Edge) => k.oneWay !== 1;
  const neighbours = new Map<string, [Edge, string][]>(), dist = new Map<string, Offset>(), queue = new Heap();
  const add = (a: string, k: Edge, b: string) => { const l = neighbours.get(a); if (l) l.push([k, b]); else neighbours.set(a, [[k, b]]); };
  for (const k of graph.edges) if (usable(k, o)) {
    if (forward(k)) add(k.from, k, k.to);
    if (backward(k)) add(k.to, k, k.from);
  }
  const better = (n: string, from: Offset, k: Edge, m: number) => {
    const value = from.value + m * factor(k, o);
    if (value < (dist.get(n)?.value ?? Infinity)) { dist.set(n, { value, metres: from.metres + m }); queue.push([value, n]); }
  };
  const origin = { value: s.offset, metres: s.offset }, canStart = usable(s.edge, o);
  const inside = !!s.plaza?.inside;
  if (canStart) for (const g of s.plaza?.rays ?? []) better(g.to, origin, g, g.length);
  if (canStart && !inside && forward(s.edge)) better(s.edge.to, origin, s.edge, s.edge.length - s.m);
  if (canStart && !inside && backward(s.edge)) better(s.edge.from, origin, s.edge, s.m);
  while (!queue.empty) {
    const [d, n] = queue.pop(), reached = dist.get(n)!;
    if (d <= reached.value) for (const [k, b] of neighbours.get(n) ?? []) better(b, reached, k, k.length);
  }
  return (z) => {
    const k = z.edge, f = factor(k, o);
    if (!canStart || !usable(k, o)) return null;
    let best: Offset | null = null;
    const take = (from: Offset | undefined, m: number) => {
      const value = from ? from.value + m * f + z.offset : Infinity;
      if (from && value < (best?.value ?? Infinity)) best = { value, metres: from.metres + m + z.offset };
    };
    for (const g of z.plaza?.rays ?? []) take(dist.get(g.to), g.length);
    const g = direct(s, z);
    if (g) take(origin, g.length);
    if (z.plaza?.inside) return best;
    if (forward(k)) take(dist.get(k.from), z.m);
    if (backward(k)) take(dist.get(k.to), k.length - z.m);
    if (k === s.edge && !inside && (z.m === s.m || (z.m > s.m ? forward(k) : backward(k)))) take(origin, Math.abs(z.m - s.m));
    return best;
  };
}

export const walkMinutes = (metres: number, kmh: number) => Math.max(1, Math.ceil(metres / (kmh * 1000 / 60)));
