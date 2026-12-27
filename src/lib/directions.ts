import { haversine, projectPoint, toMetres, type Point } from './geo.ts';

export type Direction = 'go' | 'left' | 'right' | 'slightLeft' | 'slightRight' | 'back';
/** One step of the directions. compass: only for the first, 0 = north, clockwise in eighths. */
export interface Step { direction: Direction; metres: number; compass?: number; near?: string }

const SMOOTH_M = 5, SHORT_M = 12, NEARBY_M = 20;

/** Drops small jags (Douglas-Peucker), so that not every bend becomes an instruction. */
function smooth(l: Point[]): Point[] {
  if (l.length < 3) return l;
  let far = 0, farthest = 0;
  for (let i = 1; i < l.length - 1; i++) { const d = projectPoint(l[i], l[0], l.at(-1)!).offset; if (d > far) { far = d; farthest = i; } }
  return far <= SMOOTH_M ? [l[0], l.at(-1)!] : [...smooth(l.slice(0, farthest + 1)).slice(0, -1), ...smooth(l.slice(farthest))];
}
const course = (a: Point, b: Point) => { const [p, q] = [toMetres(a), toMetres(b)]; return Math.atan2(q[0] - p[0], q[1] - p[1]) * 180 / Math.PI; };

/** Path as steps. landmarks: known places that help with orientation when turning. */
export function describe(route: Point[], landmarks: { name: string; point: Point }[] = []): Step[] {
  let l = smooth(route);
  // Merge short pieces in between with the next one.
  l = l.filter((p, i) => !i || i === l.length - 1 || haversine(l[i - 1], p) >= SHORT_M);
  const out: Step[] = [];
  for (let i = 1; i < l.length; i++) {
    const m = haversine(l[i - 1], l[i]), k = course(l[i - 1], l[i]);
    if (i === 1) { out.push({ direction: 'go', metres: m, compass: ((Math.round(k / 45) % 8) + 8) % 8 }); continue; }
    const turn = ((k - course(l[i - 2], l[i - 1]) + 540) % 360) - 180, a = Math.abs(turn);
    if (a < 25) { out.at(-1)!.metres += m; continue; }
    const nearest = landmarks.map((x) => ({ x, d: haversine(x.point, l[i - 1]) })).filter((x) => x.d <= NEARBY_M).sort((x, y) => x.d - y.d)[0];
    const side = turn < 0 ? 'left' : 'right';
    out.push({ direction: a > 150 ? 'back' : a < 55 ? side === 'left' ? 'slightLeft' : 'slightRight' : side, metres: m, ...(nearest && { near: nearest.x.name }) });
  }
  return out;
}
