import { haversine, projiziere, zuMeter, type Punkt } from './geo.ts';

export type Richtung = 'los' | 'links' | 'rechts' | 'halblinks' | 'halbrechts' | 'zurueck';
/** Ein Schritt der Wegbeschreibung. himmel: nur beim ersten, 0 = Norden, im Uhrzeigersinn in Achteln. */
export interface Schritt { richtung: Richtung; meter: number; himmel?: number; bei?: string }

const GLATT_M = 5, KURZ_M = 12, BEI_M = 20;

/** Lässt kleine Zacken weg (Douglas-Peucker), damit nicht jeder Knick eine Anweisung wird. */
function glaette(l: Punkt[]): Punkt[] {
  if (l.length < 3) return l;
  let weit = 0, bei = 0;
  for (let i = 1; i < l.length - 1; i++) { const d = projiziere(l[i], l[0], l.at(-1)!).abstand; if (d > weit) { weit = d; bei = i; } }
  return weit <= GLATT_M ? [l[0], l.at(-1)!] : [...glaette(l.slice(0, bei + 1)).slice(0, -1), ...glaette(l.slice(bei))];
}
const kurs = (a: Punkt, b: Punkt) => { const [p, q] = [zuMeter(a), zuMeter(b)]; return Math.atan2(q[0] - p[0], q[1] - p[1]) * 180 / Math.PI; };

/** Weg als Schritte. marken: bekannte Orte, an denen man sich beim Abbiegen orientieren kann. */
export function beschreibe(route: Punkt[], marken: { name: string; punkt: Punkt }[] = []): Schritt[] {
  let l = glaette(route);
  // Kurze Zwischenstücke mit dem nächsten zusammenfassen.
  l = l.filter((p, i) => !i || i === l.length - 1 || haversine(l[i - 1], p) >= KURZ_M);
  const aus: Schritt[] = [];
  for (let i = 1; i < l.length; i++) {
    const m = haversine(l[i - 1], l[i]), k = kurs(l[i - 1], l[i]);
    if (i === 1) { aus.push({ richtung: 'los', meter: m, himmel: ((Math.round(k / 45) % 8) + 8) % 8 }); continue; }
    const dreh = ((k - kurs(l[i - 2], l[i - 1]) + 540) % 360) - 180, a = Math.abs(dreh);
    if (a < 25) { aus.at(-1)!.meter += m; continue; }
    const nah = marken.map((x) => ({ x, d: haversine(x.punkt, l[i - 1]) })).filter((x) => x.d <= BEI_M).sort((x, y) => x.d - y.d)[0];
    const seite = dreh < 0 ? 'links' : 'rechts';
    aus.push({ richtung: a > 150 ? 'zurueck' : a < 55 ? `halb${seite}` : seite, meter: m, ...(nah && { bei: nah.x.name }) });
  }
  return aus;
}
