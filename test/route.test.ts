import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { haversine, type Point } from '../src/lib/geo.ts';
import { snapToEdge, findRoute, walkMinutes, type Graph, type Edge, type Snap } from '../src/lib/route.ts';

const P = (x: number, y: number): Point => [12.37 + x / 69450, 51.35 + y / 111195];
const length = (g: Point[]) => g.reduce((x, p, i) => (i ? x + haversine(g[i - 1], p) : 0), 0);
function graph(edges: [string, string, Point[], Partial<Edge>?][]): Graph {
  const vertices: Record<string, Point> = {};
  return {
    vertices,
    edges: edges.map(([from, to, geometry, more], i) => {
      vertices[from] = geometry[0]; vertices[to] = geometry.at(-1)!;
      return { id: `${i}`, from, to, geometry, length: length(geometry), stairs: false, indoor: false, oneWay: 0, blocked: false, seasonal: false, ...more };
    }),
  };
}
const snapAt = (g: Graph, p: Point, max = 30): Snap => { const l = snapToEdge(g, p, { max }); assert.ok(l); return l; };
const near = (a: number, b: number, tol = 0.5) => assert.ok(Math.abs(a - b) <= tol, `${a} instead of ${b}`);
// Square of 100 m: a bottom left, b bottom right, c top right, d top left
const [a, b, c, d] = [P(0, 0), P(100, 0), P(100, 100), P(0, 100)];
const square = (attrs: Partial<Edge> = {}) => graph([['a', 'b', [a, b], attrs], ['b', 'c', [b, c]], ['c', 'd', [c, d]], ['d', 'a', [d, a]]]);

test('Dijkstra takes the shorter path and returns matching geometry', () => {
  const g = square();
  const r = findRoute(g, [snapAt(g, P(10, 0))], [snapAt(g, P(100, 40))])!;
  near(r.metres, 130);
  near(length(r.geometry), 130);
  assert.equal(r.geometry.length, 3);
});

test('Projection splits the edge, does not jump to the vertex; the offset counts', () => {
  const g = square();
  const l = snapAt(g, P(30, 8));
  near(l.m, 30); near(l.offset, 8);
  near(findRoute(g, [l], [snapAt(g, P(60, 0))])!.metres, 38);
  assert.equal(snapToEdge(g, P(50, 50), { max: 30 }), null);
});

test('Same edge in both directions, with a bend', () => {
  const g = graph([['x', 'y', [P(0, 0), P(50, 0), P(50, 50)]]]);
  const [s, z] = [snapAt(g, P(20, 0)), snapAt(g, P(50, 30))];
  for (const r of [findRoute(g, [s], [z])!, findRoute(g, [z], [s])!]) { near(r.metres, 60); near(length(r.geometry), 60); assert.equal(r.geometry.length, 3); }
  near(findRoute(g, [s], [s])!.metres, 0);
});

test('Same edge against the one-way: once around the outside', () => {
  const g = square({ oneWay: 1 });
  const [s, z] = [snapAt(g, P(70, 0)), snapAt(g, P(20, 0))];
  near(findRoute(g, [z], [s])!.metres, 50);
  near(findRoute(g, [s], [z])!.metres, 350);
  const h = square({ oneWay: -1 });
  near(findRoute(h, [snapAt(h, P(20, 0))], [snapAt(h, P(70, 0))])!.metres, 350);
});

test('Same edge: a detour over other paths can be shorter', () => {
  const g = graph([['x', 'y', [P(0, 0), P(0, 100), P(5, 100), P(5, 0)]], ['x', 'y', [P(0, 0), P(5, 0)]]]);
  const r = findRoute(g, [{ ...snapAt(g, P(0, 10)) }], [{ ...snapAt(g, P(5, 10)) }])!;
  near(r.metres, 25);
});

test('Blocked edges, no route, stairs', () => {
  const g = square({ blocked: true });
  near(snapAt(g, P(10, 1)).offset, 10, 0.1);
  near(findRoute(g, [snapAt(g, P(0, 10))], [snapAt(g, P(100, 10))])!.metres, 280);
  const two = graph([['a', 'b', [a, b]], ['c', 'd', [c, d]]]);
  assert.equal(findRoute(two, [snapAt(two, a)], [snapAt(two, c)]), null);
  assert.equal(findRoute(two, [], [snapAt(two, c)]), null);
  const t = square({ stairs: true });
  const [s, z] = [snapToEdge(t, P(0, 10), { max: 5 })!, snapToEdge(t, P(100, 10), { max: 5 })!];
  const normal = findRoute(t, [s], [z])!, without = findRoute(t, [s], [z], { stepFree: true })!;
  near(normal.metres, 120); assert.equal(normal.stairways, 1);
  near(without.metres, 280); assert.equal(without.stairways, 0);
});

test('Wheelchair: rough path only without a sensible detour, never a suspension bridge, metres stay real', () => {
  const runWith = (surfaceGrade: 'rough' | 'unsuitable', from: number) => {
    const g = square({ surfaceGrade });
    const [s, z] = [snapToEdge(g, P(0, from), { max: 5 })!, snapToEdge(g, P(100, from), { max: 5 })!];
    return findRoute(g, [s], [z], { stepFree: true })!;
  };
  near(runWith('rough', 10).metres, 280); // Detour of 280 instead of 20 + 4 x 100
  assert.equal(runWith('rough', 10).rough, 0);
  near(runWith('unsuitable', 10).metres, 280);
});

test('Several starts and targets: the cheapest pair wins', () => {
  const g = square();
  const r = findRoute(g, [snapAt(g, P(0, 90)), snapAt(g, P(40, 0))], [snapAt(g, P(100, 80)), snapAt(g, P(70, 0))])!;
  near(r.metres, 30);
  assert.deepEqual([r.start, r.target], [1, 1]);
});

test('In doubt GPS prefers the outdoor path', () => {
  const g = graph([['t', 'u', [P(0, 0), P(100, 0)], { indoor: true }], ['v', 'w', [P(0, 6), P(100, 6)]]]);
  assert.equal(snapToEdge(g, P(50, 1), { max: 30 })!.edge.from, 't');
  assert.equal(snapToEdge(g, P(50, 1), { max: 30, indoorPenalty: 10 })!.edge.from, 'v');
});

test('Walking time', () => {
  assert.equal(walkMinutes(400, 4), 6);
  assert.equal(walkMinutes(401, 4), 7);
  assert.equal(walkMinutes(0, 4), 1);
});

test('Real data: Dijkstra agrees with Floyd-Warshall', async () => {
  const g = JSON.parse(await readFile(new URL('../data/graph.json', import.meta.url), 'utf8')) as Graph;
  const ids = Object.keys(g.vertices), index = new Map(ids.map((k, i) => [k, i])), n = ids.length;
  const m = new Float64Array(n * n).fill(Infinity);
  for (let i = 0; i < n; i++) m[i * n + i] = 0;
  for (const k of g.edges) if (!k.blocked) {
    const [x, y] = [index.get(k.from)!, index.get(k.to)!];
    if (k.oneWay !== -1) m[x * n + y] = Math.min(m[x * n + y], k.length);
    if (k.oneWay !== 1) m[y * n + x] = Math.min(m[y * n + x], k.length);
  }
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = m[i * n + k] + m[k * n + j];
    if (x < m[i * n + j]) m[i * n + j] = x;
  }
  const openEdges = g.edges.filter((k) => !k.blocked);
  let verified = 0;
  for (let i = 0; i < 300; i++) {
    const [s, z] = [openEdges[(i * 37) % openEdges.length], openEdges[(i * 101 + 13) % openEdges.length]];
    if (s === z) continue;
    const snap = (edge: Edge, part: number): Snap => ({ edge, m: edge.length * part, point: edge.geometry[0], offset: 0 });
    const [ls, lz] = [snap(s, 0.3), snap(z, 0.6)];
    let expected = Infinity;
    for (const [x, dx] of [[s.to, s.oneWay !== -1 ? 0.7 : Infinity], [s.from, s.oneWay !== 1 ? 0.3 : Infinity]] as const)
      for (const [y, dy] of [[z.from, z.oneWay !== -1 ? 0.6 : Infinity], [z.to, z.oneWay !== 1 ? 0.4 : Infinity]] as const)
        expected = Math.min(expected, dx * s.length + m[index.get(x)! * n + index.get(y)!] + dy * z.length);
    const r = findRoute(g, [ls], [lz]);
    if (expected === Infinity) assert.equal(r, null);
    else { near(r!.metres, expected, 0.01); near(length(r!.geometry), expected, 0.6); verified++; }
  }
  assert.ok(verified > 250);
});
