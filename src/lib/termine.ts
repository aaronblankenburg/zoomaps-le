export interface Termin { zeit: string; name: string; art: ('F' | 'K')[]; ziel: string; wo: string; /** Bildzeichen, falls das Ziel selbst kein Tier ist. */ tier?: string }
export interface Tagesplan { laufend: Termin[]; naechste: Termin[]; spaeter: Termin[]; vorbei: Termin[] }

/** Die Dauer nennt der Zoo nicht. So lange gilt ein Termin als gerade begonnen. */
export const LAUFEND_MIN = 15;
/** Danach weist die App darauf hin, dass die Zeiten überholt sein können. */
const ALT_TAGE = 90;

export const minuten = (zeit: string) => { const [h, m] = zeit.split(':').map(Number); return h * 60 + m; };

/** Minuten seit Mitternacht in Leipzig, gleich in welcher Zeitzone das Gerät steht. */
export function zooMinuten(jetzt: Date): number {
  return minuten(jetzt.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
}

export function tagesplan(termine: Termin[], jetzt: number): Tagesplan {
  const offen = termine.filter((t) => minuten(t.zeit) > jetzt).sort((a, b) => minuten(a.zeit) - minuten(b.zeit));
  const seit = (t: Termin) => jetzt - minuten(t.zeit);
  return {
    laufend: termine.filter((t) => seit(t) >= 0 && seit(t) < LAUFEND_MIN),
    naechste: offen.filter((t) => t.zeit === offen[0].zeit),
    spaeter: offen.filter((t) => t.zeit !== offen[0].zeit),
    vorbei: termine.filter((t) => seit(t) >= LAUFEND_MIN),
  };
}

export const istAlt = (stand: string, jetzt: Date) => jetzt.getTime() - Date.parse(stand) > ALT_TAGE * 864e5;
