import { inRing, projectPoint, type Point } from './geo.ts';

export interface Position { point: Point; accuracy: number }
export type Verdict = 'good' | 'inaccurate' | 'outside';

/** Metres to the grounds, 0 inside. */
export const distanceToZoo = (point: Point, boundary: Point[]) =>
  (inRing(point, boundary) ? 0 : Math.min(...boundary.slice(1).map((p, i) => projectPoint(point, boundary[i], p).offset)));

/** Outside only counts beyond the buffer and if the accuracy circle no longer touches the grounds either. */
export function assess({ point, accuracy }: Position, boundary: Point[], maxError: number, buffer: number): Verdict {
  if (distanceToZoo(point, boundary) > Math.max(accuracy, buffer)) return 'outside';
  return accuracy > maxError ? 'inaccurate' : 'good';
}

/** Circle as a polygon ring for the map. */
export function circle([lon, lat]: Point, radius: number, corners = 48): Point[] {
  const dy = radius / 111195, dx = dy / Math.cos(lat * Math.PI / 180);
  return Array.from({ length: corners + 1 }, (_, i): Point => {
    const w = (i % corners) / corners * 2 * Math.PI;
    return [lon + dx * Math.cos(w), lat + dy * Math.sin(w)];
  });
}
