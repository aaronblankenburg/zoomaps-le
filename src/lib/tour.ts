import { mitTerminen, PUFFER_MIN, TERMIN_MIN } from './ablauf.ts';
import type { Abstand } from './route.ts';

/** Verschiebt einzelne Ziele und dreht Abschnitte um, solange es kürzer wird. */
function verbessere(tour: number[], laenge: (t: number[]) => number): number[] {
  const n = tour.length;
  let best = laenge(tour);
  for (let besser = true; besser;) {
    besser = false;
    const probiere = (t: number[]) => { const l = laenge(t); if (l < best - 0.01) { tour = t; best = l; besser = true; } };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const t = tour.filter((_, x) => x !== i);
      t.splice(j, 0, tour[i]);
      probiere(t);
      if (i < j) probiere([...tour.slice(0, i), ...tour.slice(i, j + 1).reverse(), ...tour.slice(j + 1)]);
    }
  }
  return tour;
}

/**
 * Reihenfolge für mehrere Ziele: immer zum nächsten, danach so lange einzelne Ziele
 * verschieben und Abschnitte umdrehen, wie es kürzer wird. Kosten dürfen je Richtung verschieden
 * sein (Einbahnwege). Nicht erreichbare Ziele (Infinity) landen am Ende.
 * bewerte ersetzt die Weglänge als Maß; anfang ist eine zusätzliche Reihenfolge zum Ausprobieren.
 */
export function ordne(vomStart: number[], kosten: number[][], bewerte?: (tour: number[], weg: (von: number, nach: number) => number) => number, anfang?: number[]): number[] {
  const n = vomStart.length;
  const teuer = 1e7;
  const k = (a: number, b: number) => Math.min(teuer, a < 0 ? vomStart[b] : kosten[a][b]);
  const laenge = (t: number[]) => bewerte ? bewerte(t, k) : t.reduce((x, z, i) => x + k(i ? t[i - 1] : -1, z), 0);
  // Mehrere Anläufe, je einer mit jedem Ziel als erstem: Ein einzelner bleibt leicht in einer mittelmäßigen Lösung hängen.
  let beste: number[] = [];
  for (let erstes = anfang ? -1 : 0; erstes < n; erstes++) {
    let tour = erstes < 0 ? [...anfang!] : [erstes];
    const offen = new Set([...vomStart.keys()].filter((x) => !tour.includes(x)));
    while (offen.size) {
      const von = tour.at(-1)!;
      const z = [...offen].reduce((x, y) => (k(von, y) < k(von, x) ? y : x));
      tour.push(z);
      offen.delete(z);
    }
    tour = verbessere(tour, laenge);
    const best = laenge(tour);
    if (!beste.length || best < laenge(beste)) beste = tour;
  }
  return beste;
}

// ---------- Halte mit mehreren Sichtpunkten ----------
/** punkte: Nummern der Sichtpunkte. zeiten: Anfänge der Termine in Minuten. */
export interface Halt { punkte: number[]; zeiten: number[]; dauer: number }
/** Wege zwischen allen Sichtpunkten: Zeile 0 ab dem Start, Zeile i + 1 ab Sichtpunkt i. */
export type Wege = (Abstand | null)[][];
export interface Zeitraum { start: number; schluss: number; jeMin: number }
const TEUER = 1e7;

/**
 * Wählt je Halt den Sichtpunkt so, dass die ganze Strecke am kürzesten wird, nicht nur der nächste Abschnitt.
 * Merkt sich dafür zu jedem Sichtpunkt den besten Weg bis dorthin. Mit zeit zählen zuerst erreichte Termine.
 * Unerreichbare Halte bleiben null, der Weg geht danach vom vorigen weiter.
 */
export function waehlePunkte(tour: Halt[], wege: Wege, zeit?: Zeitraum): { wert: number; punkte: (number | null)[] } {
  type Stand = { zeile: number; punkt: number | null; um: number; weg: number; wert: number; vorher: Stand | null };
  let stand: Stand[] = [{ zeile: 0, punkt: null, um: zeit?.start ?? 0, weg: 0, wert: 0, vorher: null }];
  let fehlt = 0;
  for (const h of tour) {
    const neu: Stand[] = [], hatTermin = zeit && h.zeiten.some((x) => x >= zeit.start);
    for (const p of h.punkte) {
      let best: Stand | null = null;
      for (const s of stand) {
        const w = wege[s.zeile][p];
        if (!w) continue;
        let { um, wert } = s;
        const weg = s.weg + w.wert;
        if (zeit) {
          const da = um + w.meter / zeit.jeMin, termin = hatTermin ? h.zeiten.find((x) => x >= da + PUFFER_MIN) : undefined;
          const verpasst = hatTermin && termin === undefined ? 1e5 : 0;
          const neuUm = termin === undefined ? da + h.dauer : termin + TERMIN_MIN;
          wert += verpasst + neuUm - um + w.wert / zeit.jeMin;
          um = neuUm;
        } else wert = weg;
        if (!best || wert < best.wert) best = { zeile: p + 1, punkt: p, um, weg, wert, vorher: s };
      }
      if (best) neu.push(best);
    }
    if (neu.length) stand = neu;
    else { fehlt++; stand = stand.map((s) => ({ ...s, punkt: null, vorher: s })); }
  }
  const ende = (s: Stand) => s.wert + (zeit ? Math.max(0, s.um - zeit.schluss) * 100 : 0);
  const beste = stand.reduce((a, b) => (ende(b) < ende(a) ? b : a));
  const punkte: (number | null)[] = [];
  for (let s = beste; s.vorher; s = s.vorher) punkte.unshift(s.punkt);
  return { wert: ende(beste) + fehlt * TEUER, punkte };
}

/** Beste Reihenfolge der Halte samt freier Wahl der Sichtpunkte. ende: fester letzter Halt, etwa der Ausgang. */
export function planeTour(halte: Halt[], wege: Wege, ende: Halt | null, zeit?: Zeitraum): number[] {
  const { min } = Math;
  const naechster = (von: number[], nach: number[]) => von.reduce((x, a) => nach.reduce((y, b) => min(y, wege[a][b]?.wert ?? Infinity), x), Infinity);
  const zeilen = halte.map((h) => h.punkte.map((p) => p + 1));
  const vomStart = halte.map((h) => naechster([0], h.punkte)), kosten = zeilen.map((a, i) => halte.map((h, j) => (i === j ? 0 : naechster(a, h.punkte))));
  const hinaus = zeilen.map((a) => (ende ? min(1e5, naechster(a, ende.punkte)) : 0));
  // Erst grob mit dem jeweils kürzesten Abstand zweier Halte, das geht schnell. Dann genau mit den Sichtpunkten.
  const nachZeit = [...halte.keys()].sort((a, b) => (halte[a].zeiten.find((x) => x >= zeit!.start) ?? 1e4) - (halte[b].zeiten.find((x) => x >= zeit!.start) ?? 1e4));
  const grob = zeit ? mitTerminen(zeit.start, zeit.schluss, halte.map((h) => h.zeiten), hinaus.map((x) => x / zeit.jeMin)) : null;
  const anfang = ordne(vomStart, kosten, grob ? (tour, weg) => grob(tour, (a, b) => weg(a, b) / zeit!.jeMin)
    : (tour, weg) => tour.reduce((x, z, i) => x + weg(i ? tour[i - 1] : -1, z), 0) + (tour.length ? hinaus[tour.at(-1)!] : 0), zeit ? nachZeit : undefined);
  const genau = (t: number[]) => waehlePunkte([...t.map((i) => halte[i]), ...(ende ? [ende] : [])], wege, zeit).wert;
  return [anfang, anfang.toReversed(), ...(zeit ? [nachZeit] : [])].map((t) => verbessere(t, genau)).reduce((a, b) => (genau(b) < genau(a) ? b : a));
}
