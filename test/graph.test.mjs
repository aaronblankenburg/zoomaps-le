import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine } from '../src/lib/geo.ts';
import { snapToEdge, findRoute, pathsFrom } from '../src/lib/route.ts';
import { hasLineOfSight } from '../src/lib/plaza.ts';
import { attribute, buildGraph, walkable, crossLinks } from '../scripts/lib/graph.mjs';

const P = (x, y) => [12.37 + x / 69450, 51.35 + y / 111195]; // roughly metres
function path(ref, points, tags = { highway: 'footway' }, accessClass = 'visitor') {
  const parts = [];
  for (let i = 1; i < points.length; i++) {
    const [[a, pa], [b, pb]] = [points[i - 1], points[i]];
    parts.push({ a, b, pa, pb, m: haversine(pa, pb) });
  }
  return { ref, tags, accessClass, areaFeature: tags.area === 'yes', parts };
}
const A = [1, P(0, 0)], B = [2, P(50, 0)], C = [3, P(100, 0)], D = [4, P(50, 50)], X = [5, P(25, 0)];
const network = () => [path('way/1', [A, X, B, C]), path('way/2', [B, D])];
const construct = (paths, features = [], more = {}) => buildGraph(paths, { entranceId: 1, corrections: { features }, ...more });
const line = (coordinates, properties) => ({ type: 'Feature', properties: { hint: 'Test', ...properties }, geometry: { type: 'LineString', coordinates } });
const sum = (g) => g.edges.reduce((x, k) => x + k.length, 0);

test('Vertices only at crossings and ends, full geometry is kept', () => {
  const g = construct(network());
  assert.deepEqual(Object.keys(g.vertices).sort(), ['1', '2', '3', '4']);
  assert.equal(g.edges.length, 3);
  assert.equal(g.edges[0].geometry.length, 3);
  assert.ok(Math.abs(sum(g) - 150) < 0.5);
});

test('Attributes from tags', () => {
  const a = (tags, accessClass) => attribute(path('w', [A, B], tags, accessClass));
  assert.equal(a({ highway: 'steps' }).stairs, true);
  assert.equal(a({ highway: 'footway', oneway: 'yes' }).oneWay, 1);
  assert.equal(a({ highway: 'footway', oneway: '-1' }).oneWay, -1);
  assert.equal(a({ highway: 'footway', oneway: 'yes', 'oneway:foot': 'no' }).oneWay, 0);
  assert.equal(a({ highway: 'service' }, 'doubtful').blocked, true);
  assert.equal(attribute(path('w', [A, B]), { emergencyExits: new Set([2]) }).reason, 'emergency exit');
});

test('Service paths are absent, islands are discarded, paths behind closures are blocked', () => {
  const g = construct([...network(), path('way/3', [C, [6, P(150, 0)]], undefined, 'blocked'), path('way/4', [[7, P(0, 90)], [8, P(9, 90)]]),
    path('way/5', [D, [9, P(50, 80)]], undefined, 'doubtful'), path('way/6', [[9, P(50, 80)], [10, P(80, 80)]])]);
  assert.ok(!g.edges.some((k) => k.id.startsWith('way/3')));
  assert.deepEqual(g.discarded.map((k) => k.id), ['way/4#0']);
  assert.equal(g.edges.find((k) => k.id === 'way/6#0').reason, 'only reachable via blocked paths');
});

test('One-way and closures in reachability', () => {
  const g = construct([path('way/1', [A, B], { highway: 'footway', oneway: 'yes' }), path('way/2', [B, C], undefined, 'doubtful')]);
  assert.deepEqual([...walkable(g, 1)], ['1', '2']);
  assert.deepEqual([...walkable(g, 2)], ['2']);
  assert.deepEqual([...walkable(g, 1, { backwards: true })], ['1']);
});

test('Correction blocks only the drawn part', () => {
  const g = construct(network(), [line([P(50, 0), P(100, 0)], { action: 'change', blocked: true })]);
  assert.deepEqual(g.edges.filter((k) => k.blocked).map((k) => [k.from, k.to, k.reason]), [['2', '3', 'Test']]);
});

test('Correction survives when OSM splits and renumbers the way', () => {
  const k = [line([P(0, 0), P(100, 0)], { action: 'change', blocked: true, osm: 'way/1' })];
  const fresh = [path('way/901', [A, X]), path('way/902', [C, B, X]), path('way/2', [B, D])];
  const g = construct(fresh, k);
  assert.deepEqual(g.edges.filter((x) => x.reason === 'Test').map((x) => x.id.split('#')[0]).sort(), ['way/901', 'way/902', 'way/902']);
});

test('Correction: one-way follows the drawn direction', () => {
  const k = [line([P(100, 0), P(50, 0)], { action: 'change', oneWay: 1 })];
  assert.equal(construct(network(), k).edges.find((x) => x.to === '3').oneWay, -1);
});

test('Correction opens a doubtful path', () => {
  const w = [...network(), path('way/5', [D, C], undefined, 'doubtful')];
  const g = construct(w, [line([P(50, 50), P(100, 0)], { action: 'change', blocked: false })]);
  const k = g.edges.find((x) => x.id === 'way/5#0');
  assert.equal(k.blocked, false);
  assert.equal(k.reason, undefined);
});

test('A new path splits the edge it meets', () => {
  const g = construct(network(), [line([P(75, 1), P(75, 30)], { action: 'new', stairs: true })]);
  const fresh = g.edges.find((k) => k.id === 'correction/1#0');
  assert.equal(fresh.stairs, true);
  assert.equal(g.edges.filter((k) => k.from === fresh.from || k.to === fresh.from).length, 3);
  assert.ok(Math.abs(sum(g) - 180) < 1.5);
});

test('Faulty corrections fail loudly', () => {
  assert.throws(() => construct(network(), [line([P(0, 40), P(9, 40)], { action: 'change', blocked: true })]), /matches no path/);
  assert.throws(() => construct(network(), [line([P(0, 40), P(9, 40)], { action: 'new' })]), /neither end/);
  assert.throws(() => construct(network(), [line([P(0, 0), P(50, 0)], { action: 'change', blocked: 'yes' })]), /invalid value/);
});

test('Path crosses the plaza border without a shared point', () => {
  const plaza = path('way/9', [[11, P(0, 0)], [12, P(40, 0)], [13, P(40, 40)], [14, P(0, 40)], [11, P(0, 0)]], { highway: 'footway', area: 'yes' });
  const across = path('way/8', [[1, P(-20, 10)], [2, P(20, 10)]]), detached = path('way/7', [[13, P(40, 40)], [15, P(60, 60)]]);
  const g = construct([plaza, across, detached]), BORDER = 'way/9/border-way/8-0';
  assert.ok(Object.keys(g.vertices).includes(BORDER));
  assert.ok(g.edges.some((k) => k.id.includes('/cross') && [k.from, k.to].sort().join() === ['13', BORDER].sort().join()));
  const bridgeType = { ...across, tags: { highway: 'footway', layer: '1' } };
  assert.ok(!Object.keys(construct([plaza, bridgeType, detached]).vertices).some((k) => k.includes('border')));
});

test('From the middle of the plaza and its border it is a straight line to every visible corner', () => {
  // L-shaped plaza: at (10, 10) there is a reflex corner.
  const corners = [P(0, 0), P(40, 0), P(40, 10), P(10, 10), P(10, 40), P(0, 40), P(0, 0)];
  const plaza = path('way/9', corners.map((p, i) => [i % 6 + 1, p]), { highway: 'footway', area: 'yes' });
  const g = construct([plaza, path('way/10', [[1, P(0, 0)], [21, P(-20, 0)]])]);
  const routeBetween = (a, b) => { const [x, y] = [a, b].map((p) => snapToEdge(g, p, { max: 30 })), r = findRoute(g, [x], [y]); assert.ok(Math.abs(r.metres - pathsFrom(g, x)(y).metres) < 0.01); return r; };
  const near = (x, y) => assert.ok(Math.abs(x - y) < 0.2, `${x} instead of ${y}`);
  near(routeBetween(P(5, 5), P(30, 3)).metres, Math.hypot(25, 2));
  // Around the reflex corner, not across it.
  const r = routeBetween(P(30, 5), P(5, 30));
  near(r.metres, 2 * Math.hypot(20, 5));
  assert.ok(r.geometry.some((p) => haversine(p, P(10, 10)) < 0.1));
  // From border to border, both away from any corner.
  near(routeBetween(P(25, 0), P(0, 20)).metres, Math.hypot(15, 10) + Math.hypot(10, 10));
});

test('Plaza: diagonal instead of along the border, but not through an obstacle', () => {
  const ring = [[1, P(0, 0)], [2, P(40, 0)], [3, P(40, 40)], [4, P(0, 40)], [1, P(0, 0)]].map(([id, c]) => ({ id, c }));
  assert.deepEqual(crossLinks(ring, [1, 3]).map((k) => k.sort()), [[1, 3]]);
  const house = [P(15, 15), P(25, 15), P(25, 25), P(15, 25), P(15, 15)];
  assert.deepEqual(crossLinks(ring, [1, 3], [house]), []);
  const angle = [[1, P(0, 0)], [2, P(40, 0)], [3, P(40, 10)], [4, P(10, 10)], [5, P(10, 40)], [6, P(0, 40)], [1, P(0, 0)]].map(([id, c]) => ({ id, c }));
  assert.ok(crossLinks(angle, [3, 5]).every(([a, b]) => ![a, b].includes(3) || ![a, b].includes(5)));
});

test('Cross links never cut a reflex corner but may graze it', () => {
  const ring = [P(0, 0), P(40, 0), P(40, 40), P(21, 40), P(20, 20), P(19, 40), P(0, 40), P(0, 0)], free = (a, b) => hasLineOfSight(a, b, { ring, obstacles: [] });
  assert.ok(free(P(0, 10), P(40, 10)));
  assert.ok(free(P(0, 20), P(40, 20)));
  assert.ok(!free(P(0, 23), P(40, 23)));
  assert.ok(!free(P(0, 39), P(40, 39)));
  assert.ok(free(P(0, 0), P(40, 0)));
  assert.ok(!hasLineOfSight(P(0, 10), P(40, 10), { ring, obstacles: [[P(19, 9), P(21, 9), P(21, 11), P(19, 11), P(19, 9)]] }));
});
