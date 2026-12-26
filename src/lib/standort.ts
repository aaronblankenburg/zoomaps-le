import { imRing, projiziere, type Punkt } from './geo.ts';

export interface Position { punkt: Punkt; genauigkeit: number }
export type Urteil = 'gut' | 'ungenau' | 'ausserhalb';

/** Außerhalb gilt nur, wenn auch der Genauigkeitskreis das Gelände nicht mehr berührt. */
export function beurteile({ punkt, genauigkeit }: Position, grenze: Punkt[], maxUngenau: number): Urteil {
  if (!imRing(punkt, grenze)) {
    let rand = Infinity;
    for (let i = 1; i < grenze.length; i++) rand = Math.min(rand, projiziere(punkt, grenze[i - 1], grenze[i]).abstand);
    if (rand > genauigkeit) return 'ausserhalb';
  }
  return genauigkeit > maxUngenau ? 'ungenau' : 'gut';
}

/** Kreis als Polygonring für die Karte. */
export function kreis([lon, lat]: Punkt, radius: number, ecken = 48): Punkt[] {
  const dy = radius / 111195, dx = dy / Math.cos(lat * Math.PI / 180);
  return Array.from({ length: ecken + 1 }, (_, i): Punkt => {
    const w = (i % ecken) / ecken * 2 * Math.PI;
    return [lon + dx * Math.cos(w), lat + dy * Math.sin(w)];
  });
}
