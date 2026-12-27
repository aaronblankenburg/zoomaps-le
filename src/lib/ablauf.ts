/** So viel Zeit ist für eine Fütterung oder Kommentierung eingeplant, ab ihrem Beginn. */
export const TERMIN_MIN = 15;
/** Annahme für alle anderen Halte, nur für die Planung mit Terminen. */
export const HALT_MIN = 10;
/** So viel früher soll man beim Planen da sein. */
export const PUFFER_MIN = 3;

export interface Etappe { an: number; ab: number; termin: number | null; verpasst: boolean }

/** Ablauf einer festen Reihenfolge, alles in Minuten. termine: Anfangszeiten je Halt; dauer: Aufenthalt ohne Termin. */
export function ablauf(start: number, wege: number[], termine: number[][], dauer: number[]): Etappe[] {
  let um = start;
  return wege.map((weg, i) => {
    const an = um + weg, termin = termine[i].find((x) => x >= an) ?? null;
    um = termin === null ? an + dauer[i] : termin + TERMIN_MIN;
    return { an, ab: um, termin, verpasst: termin === null && termine[i].some((x) => x >= start) };
  });
}

/**
 * Bewertet Reihenfolgen für ordne(): erst möglichst viele Termine, dann vor Schließung fertig, dann kurz.
 * Wege in Minuten; hinaus: Weg vom Halt zum Ausgang, 0 wenn egal.
 */
export function mitTerminen(start: number, schluss: number, termine: number[][], hinaus: number[]) {
  const offen = termine.map((l) => l.filter((x) => x >= start));
  return (tour: number[], weg: (von: number, nach: number) => number): number => {
    let um = start, gegangen = 0, verpasst = 0, von = -1;
    for (const h of tour) {
      const w = weg(von, h);
      um += w; gegangen += w; von = h;
      let termin = -1;
      for (const x of offen[h]) if (x >= um + PUFFER_MIN) { termin = x; break; }
      if (termin >= 0) um = termin + TERMIN_MIN;
      else { um += HALT_MIN; if (offen[h].length) verpasst++; }
    }
    if (von >= 0) { um += hinaus[von]; gegangen += hinaus[von]; }
    return verpasst * 1e5 + Math.max(0, um - schluss) * 100 + (um - start) + gegangen;
  };
}
