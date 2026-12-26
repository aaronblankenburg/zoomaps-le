import { minuten, zooMinuten } from './termine.ts';

/** Tage als MM-TT, beide Grenzen eingeschlossen. Ausnahmen gehen vor. */
export interface Zeitraum { von: string; bis: string; auf: string; zu: string }
export interface Oeffnungszeiten { stand: string; ausnahmen: Zeitraum[]; zeiten: Zeitraum[] }

/** Bleibt je Halt weniger zum Anschauen, gilt eine Tour als knapp. */
const KNAPP_JE_HALT_MIN = 5;

const zooTag = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin', month: '2-digit', day: '2-digit', year: 'numeric' }).slice(5);
export const geoeffnetAm = (z: Oeffnungszeiten, d: Date) => [...z.ausnahmen, ...z.zeiten].find((x) => x.von <= zooTag(d) && zooTag(d) <= x.bis)!;

export interface Zeitlage {
  /** offen: ab jetzt gerechnet. Sonst ab der nächsten Öffnung, heute oder morgen. */
  wann: 'offen' | 'heute' | 'morgen';
  auf: string; zu: string;
  /** Minuten, die neben dem Gehen bleiben. Negativ: selbst ohne Anschauen nicht zu schaffen. */
  rest: number;
  urteil: 'reicht' | 'knapp' | 'zuviel';
}
export function zeitlage(z: Oeffnungszeiten, jetzt: Date, gehMin: number, halte: number): Zeitlage {
  const um = zooMinuten(jetzt);
  let tag = geoeffnetAm(z, jetzt), wann: Zeitlage['wann'] = um < minuten(tag.auf) ? 'heute' : 'offen';
  if (um >= minuten(tag.zu)) { tag = geoeffnetAm(z, new Date(jetzt.getTime() + 864e5)); wann = 'morgen'; }
  const rest = minuten(tag.zu) - (wann === 'offen' ? um : minuten(tag.auf)) - gehMin;
  return { wann, auf: tag.auf, zu: tag.zu, rest, urteil: rest < 0 ? 'zuviel' : rest < halte * KNAPP_JE_HALT_MIN ? 'knapp' : 'reicht' };
}
