import { withSessions, BUFFER_MIN, SESSION_MIN } from './schedule.ts';
import type { Offset } from './route.ts';

/** Moves single targets and reverses sections as long as that makes it shorter. */
function improve(tour: number[], length: (t: number[]) => number): number[] {
  const n = tour.length;
  let best = length(tour);
  for (let better = true; better;) {
    better = false;
    const attempt = (t: number[]) => { const l = length(t); if (l < best - 0.01) { tour = t; best = l; better = true; } };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const t = tour.filter((_, x) => x !== i);
      t.splice(j, 0, tour[i]);
      attempt(t);
      if (i < j) attempt([...tour.slice(0, i), ...tour.slice(i, j + 1).reverse(), ...tour.slice(j + 1)]);
    }
  }
  return tour;
}

/**
 * Order for several targets: always to the nearest, then keep moving single targets and
 * reversing sections as long as it gets shorter. Costs may differ by direction
 * (one-way paths). Unreachable targets (Infinity) end up last.
 * rate replaces the path length as the measure; seedOrder is an additional order to try.
 */
export function orderStops(fromStart: number[], cost: number[][], rate?: (tour: number[], path: (from: number, to: number) => number) => number, seedOrder?: number[]): number[] {
  const n = fromStart.length;
  const expensive = 1e7;
  const k = (a: number, b: number) => Math.min(expensive, a < 0 ? fromStart[b] : cost[a][b]);
  const length = (t: number[]) => rate ? rate(t, k) : t.reduce((x, z, i) => x + k(i ? t[i - 1] : -1, z), 0);
  // Several attempts, one with each target first: a single one easily gets stuck in a mediocre solution.
  let shortest: number[] = [];
  for (let first = seedOrder ? -1 : 0; first < n; first++) {
    let tour = first < 0 ? [...seedOrder!] : [first];
    const remaining = new Set([...fromStart.keys()].filter((x) => !tour.includes(x)));
    while (remaining.size) {
      const from = tour.at(-1)!;
      const z = [...remaining].reduce((x, y) => (k(from, y) < k(from, x) ? y : x));
      tour.push(z);
      remaining.delete(z);
    }
    tour = improve(tour, length);
    const best = length(tour);
    if (!shortest.length || best < length(shortest)) shortest = tour;
  }
  return shortest;
}

// ---------- Stops with several viewpoints ----------
/** points: numbers of the viewpoints. times: beginnings of the sessions in minutes. */
export interface Stop { points: number[]; times: number[]; duration: number }
/** Paths between all viewpoints: row 0 from the start, row i + 1 from viewpoint i. */
export type Distances = (Offset | null)[][];
export interface Period { start: number; closing: number; perStopMin: number }
const EXPENSIVE = 1e7;

/**
 * Chooses the viewpoint of each stop so that the whole track is shortest, not just the next section.
 * Remembers the best path to every viewpoint for that. With time, sessions reached count first.
 * Unreachable stops stay null, the path then continues from the previous one.
 */
export function chooseViewpoints(tour: Stop[], paths: Distances, time?: Period): { value: number; points: (number | null)[] } {
  type State = { row: number; point: number | null; clock: number; path: number; value: number; previous: State | null };
  let states: State[] = [{ row: 0, point: null, clock: time?.start ?? 0, path: 0, value: 0, previous: null }];
  let missing = 0;
  for (const h of tour) {
    const fresh: State[] = [], hasSession = time && h.times.some((x) => x >= time.start);
    for (const p of h.points) {
      let best: State | null = null;
      for (const s of states) {
        const w = paths[s.row][p];
        if (!w) continue;
        let { clock, value } = s;
        const path = s.path + w.value;
        if (time) {
          const arrival = clock + w.metres / time.perStopMin, session = hasSession ? h.times.find((x) => x >= arrival + BUFFER_MIN) : undefined;
          const missed = hasSession && session === undefined ? 1e5 : 0;
          const replanAt = session === undefined ? arrival + h.duration : session + SESSION_MIN;
          value += missed + replanAt - clock + w.value / time.perStopMin;
          clock = replanAt;
        } else value = path;
        if (!best || value < best.value) best = { row: p + 1, point: p, clock, path, value, previous: s };
      }
      if (best) fresh.push(best);
    }
    if (fresh.length) states = fresh;
    else { missing++; states = states.map((s) => ({ ...s, point: null, previous: s })); }
  }
  const end = (s: State) => s.value + (time ? Math.max(0, s.clock - time.closing) * 100 : 0);
  const shortest = states.reduce((a, b) => (end(b) < end(a) ? b : a));
  const points: (number | null)[] = [];
  for (let s = shortest; s.previous; s = s.previous) points.unshift(s.point);
  return { value: end(shortest) + missing * EXPENSIVE, points };
}

/** Best order of the stops including the free choice of viewpoints. endStop: fixed last stop, such as the exit. */
export function planTour(stops: Stop[], paths: Distances, end: Stop | null, time?: Period): number[] {
  const { min } = Math;
  const nearest = (from: number[], to: number[]) => from.reduce((x, a) => to.reduce((y, b) => min(y, paths[a][b]?.value ?? Infinity), x), Infinity);
  const rows = stops.map((h) => h.points.map((p) => p + 1));
  const fromStart = stops.map((h) => nearest([0], h.points)), cost = rows.map((a, i) => stops.map((h, j) => (i === j ? 0 : nearest(a, h.points))));
  const wayOut = rows.map((a) => (end ? min(1e5, nearest(a, end.points)) : 0));
  // First roughly with the shortest distance between two stops, which is quick. Then exactly with the viewpoints.
  const byTime = [...stops.keys()].sort((a, b) => (stops[a].times.find((x) => x >= time!.start) ?? 1e4) - (stops[b].times.find((x) => x >= time!.start) ?? 1e4));
  const rating = time ? withSessions(time.start, time.closing, stops.map((h) => h.times), wayOut.map((x) => x / time.perStopMin)) : null;
  const seedOrder = orderStops(fromStart, cost, rating ? (tour, path) => rating(tour, (a, b) => path(a, b) / time!.perStopMin)
    : (tour, path) => tour.reduce((x, z, i) => x + path(i ? tour[i - 1] : -1, z), 0) + (tour.length ? wayOut[tour.at(-1)!] : 0), time ? byTime : undefined);
  const exact = (t: number[]) => chooseViewpoints([...t.map((i) => stops[i]), ...(end ? [end] : [])], paths, time).value;
  return [seedOrder, seedOrder.toReversed(), ...(time ? [byTime] : [])].map((t) => improve(t, exact)).reduce((a, b) => (exact(b) < exact(a) ? b : a));
}
