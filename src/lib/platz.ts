import { haversine, imRing, projiziere, schnitt, type Punkt } from './geo.ts';

/** Platz, über den man frei gehen kann. knoten: Zugänge und einspringende Ecken, dazwischen gibt es Querkanten. */
export interface Platz { knoten: string[]; ring: Punkt[]; hindernisse: Punkt[][] }

/** Auf dem Rand entlang ist erlaubt, Rundungsfehler der Koordinaten sollen nicht stören. */
const RAND_M = 0.1;
const amRand = (p: Punkt, ring: Punkt[]) => ring.some((q, i) => i && projiziere(p, ring[i - 1], q).abstand < RAND_M);

/** Liegt der Punkt auf dem Platz und nicht in einem Hindernis? */
export const aufPlatz = (p: Punkt, { ring, hindernisse }: Pick<Platz, 'ring' | 'hindernisse'>) => imRing(p, ring) && !hindernisse.some((h) => imRing(p, h));

/**
 * Kann man geradeaus von a nach b gehen? Die Strecke wird an jeder Berührung mit Umriss und Hindernissen geteilt,
 * jedes Teilstück muss auf dem Platz liegen. Einspringende Ecken darf sie also streifen, aber nicht schneiden.
 */
export function sichtfrei(a: Punkt, b: Punkt, { ring, hindernisse }: Pick<Platz, 'ring' | 'hindernisse'>): boolean {
  const t = [0, 1], lang = haversine(a, b);
  const bei = (x: number): Punkt => [a[0] + x * (b[0] - a[0]), a[1] + x * (b[1] - a[1])];
  for (const r of [ring, ...hindernisse]) for (let i = 1; i < r.length; i++) {
    const s = schnitt(a, b, r[i - 1], r[i]);
    if (s !== null) t.push(s);
    // Fast genau getroffene Ecken teilen auch.
    const e = projiziere(r[i], a, b);
    if (e.abstand < RAND_M) t.push(e.t);
  }
  t.sort((x, y) => x - y);
  return t.every((x, i) => {
    if (!i || (x - t[i - 1]) * lang < RAND_M) return true;
    const m = bei((x + t[i - 1]) / 2);
    return (imRing(m, ring) || amRand(m, ring)) && !hindernisse.some((h) => imRing(m, h) && !amRand(m, h));
  });
}
