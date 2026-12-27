import { haversine, inRing, projectPoint, intersection, type Point } from './geo.ts';

/** Plaza that can be crossed freely. vertices: accesses and reflex corners, with cross links between them. */
export interface Plaza { vertices: string[]; ring: Point[]; obstacles: Point[][] }

/** Walking along the border is allowed, rounding errors of the coordinates must not matter. */
const BORDER_M = 0.1;
const onBorder = (p: Point, ring: Point[]) => ring.some((q, i) => i && projectPoint(p, ring[i - 1], q).offset < BORDER_M);

/** Does the point lie on the plaza and not inside an obstacle? */
export const onPlaza = (p: Point, { ring, obstacles }: Pick<Plaza, 'ring' | 'obstacles'>) => inRing(p, ring) && !obstacles.some((h) => inRing(p, h));

/**
 * Can one walk straight from a to b? The line is split wherever it touches the outline or an obstacle,
 * and every part must lie on the plaza. So it may graze reflex corners but not cut them.
 */
export function hasLineOfSight(a: Point, b: Point, { ring, obstacles }: Pick<Plaza, 'ring' | 'obstacles'>): boolean {
  const t = [0, 1], length = haversine(a, b);
  const at = (x: number): Point => [a[0] + x * (b[0] - a[0]), a[1] + x * (b[1] - a[1])];
  for (const r of [ring, ...obstacles]) for (let i = 1; i < r.length; i++) {
    const s = intersection(a, b, r[i - 1], r[i]);
    if (s !== null) t.push(s);
    // Corners that are hit almost exactly split it too.
    const e = projectPoint(r[i], a, b);
    if (e.offset < BORDER_M) t.push(e.t);
  }
  t.sort((x, y) => x - y);
  return t.every((x, i) => {
    if (!i || (x - t[i - 1]) * length < BORDER_M) return true;
    const m = at((x + t[i - 1]) / 2);
    return (inRing(m, ring) || onBorder(m, ring)) && !obstacles.some((h) => inRing(m, h) && !onBorder(m, h));
  });
}
