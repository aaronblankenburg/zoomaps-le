import { inRing, projectPoint, type Point } from './geo.ts';

export interface Position { point: Point; accuracy: number }
export type Verdict = 'good' | 'inaccurate' | 'outside';

/** Outside only counts if the accuracy circle no longer touches the grounds either. */
export function assess({ point, accuracy }: Position, boundary: Point[], maxError: number): Verdict {
  if (!inRing(point, boundary)) {
    let border = Infinity;
    for (let i = 1; i < boundary.length; i++) border = Math.min(border, projectPoint(point, boundary[i - 1], boundary[i]).offset);
    if (border > accuracy) return 'outside';
  }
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
