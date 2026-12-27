import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { snapToEdge, findRoute, pathsFrom, type Graph } from '../src/lib/route.ts';
import { planTour, chooseViewpoints, type Stop, type Distances } from '../src/lib/tour.ts';

const readJson = async (d: string) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const graph = await readJson('graph') as Graph;
const raw = await readJson('animals');
const animals = (Array.isArray(raw) ? raw : Object.values(raw).find(Array.isArray)) as { id: string; viewpoints: { lon: number; lat: number }[] }[];
let z = 5;
const random = () => (z = (z * 16807) % 2147483647) / 2147483647;
const all = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => all(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));

function selection(n: number, stepFree = false) {
  const choice = animals.filter((t) => t.viewpoints.length).map((t) => ({ t, x: random() })).sort((a, b) => a.x - b.x).slice(0, n);
  const snap = (p: { lon: number; lat: number }) => snapToEdge(graph, [p.lon, p.lat], { max: 300, stepFree })!;
  const perPlace = choice.map(({ t }) => t.viewpoints.map(snap)), l = perPlace.flat();
  const start = snap({ lon: 12.3725, lat: 51.3485 });
  let index = 0;
  const stops: Stop[] = perPlace.map((p) => ({ points: p.map(() => index++), times: [], duration: 10 }));
  const paths: Distances = [start, ...l].map((a) => { const distanceTo = pathsFrom(graph, a, { stepFree }); return l.map(distanceTo); });
  return { stops, paths, l, start };
}

test('A single search for all targets measures the same as the route', () => {
  for (const stepFree of [false, true]) {
    const { paths, l, start } = selection(12, stepFree);
    [start, ...l].forEach((a, i) => l.forEach((b, j) => {
      const r = findRoute(graph, [a], [b], { stepFree });
      assert.equal(!!r, !!paths[i][j]);
      if (r) assert.ok(Math.abs(r.metres - paths[i][j]!.metres) < 0.01, `${i} ${j}: ${r.metres} ${paths[i][j]!.metres}`);
    }));
  }
});

test('Viewpoints: the whole track is shortest, not the next section', () => {
  let near = 0, whole = 0;
  for (let round = 0; round < 40; round++) {
    const { stops, paths } = selection(6);
    const { value, points } = chooseViewpoints(stops, paths);
    const length = (p: number[]) => p.reduce((x, q, i) => x + paths[i ? p[i - 1] + 1 : 0][q]!.value, 0);
    const possible = stops.reduce<number[][]>((v, h) => v.flatMap((a) => h.points.map((p) => [...a, p])), [[]]);
    assert.ok(Math.abs(value - Math.min(...possible.map(length))) < 0.01);
    assert.ok(Math.abs(length(points as number[]) - value) < 0.01);
    // This is how it used to be: always the nearest viewpoint.
    const nearest = stops.reduce<number[]>((a, h) => [...a, h.points.reduce((x, p) => (paths[a.length ? a.at(-1)! + 1 : 0][p]!.value < paths[a.length ? a.at(-1)! + 1 : 0][x]!.value ? p : x))], []);
    near += length(nearest); whole += value;
    assert.ok(value <= length(nearest) + 0.01);
  }
  assert.ok(whole < near);
});

test('Order and viewpoints together: at most 3 % above the optimum', () => {
  for (let round = 0; round < 15; round++) {
    const { stops, paths } = selection(6), end = stops.pop()!;
    const value = (t: number[]) => chooseViewpoints([...t.map((i) => stops[i]), end], paths).value;
    const t = planTour(stops, paths, end);
    assert.ok(value(t) <= 1.03 * Math.min(...all([...stops.keys()]).map(value)), `${round}`);
  }
});

test('Unreachable stops are skipped, a session outranks a shorter path', () => {
  const w = (m: number) => ({ value: m, metres: m });
  // Viewpoints 0 | 1, 2 | 3. Via 1 the total is shorter, via 2 one gets there earlier.
  const paths: Distances = [[null, w(300), w(100), w(900)], [null, null, null, null], [null, null, null, w(100)], [null, null, null, w(400)], [null, null, null, null]];
  const stops = (times: number[]): Stop[] => [[0], [1, 2], [3]].map((points, i) => ({ points, times: i === 1 ? times : [], duration: 10 }));
  assert.deepEqual(chooseViewpoints(stops([]), paths).points, [null, 1, 3]);
  const time = { start: 600, closing: 1000, perStopMin: 50 };
  assert.deepEqual(chooseViewpoints(stops([606]), paths, time).points, [null, 2, 3]);
  assert.deepEqual(chooseViewpoints(stops([640]), paths, time).points, [null, 1, 3]);
});
