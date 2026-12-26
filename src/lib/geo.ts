// Geometrie auf kleinem Raum. Punkte sind immer [lon, lat].
export type Punkt = [lon: number, lat: number];

const R = 6371008.8;
const RAD = Math.PI / 180;
const LAT0 = 51.35;
const MX = R * RAD * Math.cos(LAT0 * RAD);
const MY = R * RAD;

/** Entfernung in Metern (Haversine). */
export function haversine([lon1, lat1]: Punkt, [lon2, lat2]: Punkt): number {
  const a = Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Lokale Meterkoordinaten, für Lotfußpunkte und Schnitte im Zoo genau genug. */
export const zuMeter = ([lon, lat]: Punkt): [number, number] => [(lon - 12.37) * MX, (lat - LAT0) * MY];

/** Nächster Punkt auf der Strecke a-b, t in 0..1. */
export function projiziere(p: Punkt, a: Punkt, b: Punkt): { t: number; punkt: Punkt; abstand: number } {
  const [px, py] = zuMeter(p), [ax, ay] = zuMeter(a), [bx, by] = zuMeter(b);
  const dx = bx - ax, dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
  const punkt: Punkt = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { t, punkt, abstand: haversine(p, punkt) };
}

/** Schnittparameter t auf a-b mit c-d, sonst null. */
export function schnitt(a: Punkt, b: Punkt, c: Punkt, d: Punkt): number | null {
  const [ax, ay] = zuMeter(a), [bx, by] = zuMeter(b), [cx, cy] = zuMeter(c), [dx, dy] = zuMeter(d);
  const n = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (Math.abs(n) < 1e-12) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / n;
  const u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / n;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

export function imRing([x, y]: Punkt, ring: Punkt[]): boolean {
  let innen = false;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) innen = !innen;
  }
  return innen;
}

/** Teilstücke von a-b innerhalb des Rings als [t0, t1]. */
export function schneideZu(a: Punkt, b: Punkt, ring: Punkt[]): [number, number][] {
  const ts = [0, 1];
  for (let i = 1; i < ring.length; i++) {
    const t = schnitt(a, b, ring[i - 1], ring[i]);
    if (t !== null) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const auf = (t: number): Punkt => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  const teile: [number, number][] = [];
  for (let i = 1; i < ts.length; i++) {
    if (ts[i] - ts[i - 1] < 1e-9 || !imRing(auf((ts[i] + ts[i - 1]) / 2), ring)) continue;
    const letzter = teile.at(-1);
    if (letzter && Math.abs(letzter[1] - ts[i - 1]) < 1e-9) letzter[1] = ts[i];
    else teile.push([ts[i - 1], ts[i]]);
  }
  return teile;
}
