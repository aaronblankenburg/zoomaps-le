// Geometry on a small scale. Points are always [lon, lat].
export type Point = [lon: number, lat: number];

const R = 6371008.8;
const RAD = Math.PI / 180;
const LAT0 = 51.35;
const MX = R * RAD * Math.cos(LAT0 * RAD);
const MY = R * RAD;

/** Distance in metres (haversine). */
export function haversine([lon1, lat1]: Point, [lon2, lat2]: Point): number {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Local metre coordinates, accurate enough within the zoo for perpendicular feet and intersections. */
export const toMetres = ([lon, lat]: Point): [number, number] => [(lon - 12.37) * MX, (lat - LAT0) * MY];

/** Nearest point on the segment a-b, t in 0..1. */
export function projectPoint(p: Point, a: Point, b: Point): { t: number; point: Point; offset: number } {
  const [px, py] = toMetres(p), [ax, ay] = toMetres(a), [bx, by] = toMetres(b);
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  const point: Point = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { t, point, offset: haversine(p, point) };
}

/** Intersection parameter t on a-b with c-d, otherwise null. */
export function intersection(a: Point, b: Point, c: Point, d: Point): number | null {
  const [ax, ay] = toMetres(a), [bx, by] = toMetres(b), [cx, cy] = toMetres(c), [dx, dy] = toMetres(d);
  const n = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(n) < 1e-12) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / n;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / n;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function inRing([x, y]: Point, ring: Point[]): boolean {
  let indoor = false;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) indoor = !indoor;
  }
  return indoor;
}

/** Parts of a-b inside the ring as [t0, t1]. */
export function clipToZoo(a: Point, b: Point, ring: Point[]): [number, number][] {
  const ts = [0, 1];
  for (let i = 1; i < ring.length; i++) {
    const t = intersection(a, b, ring[i - 1], ring[i]);
    if (t !== null) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const pointAt = (t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  const parts: [number, number][] = [];
  for (let i = 1; i < ts.length; i++) {
    if (ts[i] - ts[i - 1] < 1e-9 || !inRing(pointAt((ts[i] + ts[i - 1]) / 2), ring)) continue;
    const last = parts.at(-1);
    if (last && Math.abs(last[1] - ts[i - 1]) < 1e-9) last[1] = ts[i];
    else parts.push([ts[i - 1], ts[i]]);
  }
  return parts;
}
