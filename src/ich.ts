import { blick, drehung, rund } from './lib/blick.ts';

interface Lage extends DeviceOrientationEvent { webkitCompassHeading?: number }
type MitErlaubnis = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Muss direkt aus einem Fingertipp heraus laufen, sonst lehnt iOS ab. */
export async function erlaubeSensoren(): Promise<boolean> {
  const D = (globalThis as { DeviceOrientationEvent?: MitErlaubnis }).DeviceOrientationEvent;
  if (!D) return false;
  try { return !D.requestPermission || await D.requestPermission() === 'granted'; } catch { return false; }
}

/** Meldet Blickrichtung (null ohne Kompass) und Neigung des Handys. Gibt das Abschalten zurück. */
export function beobachteLage(melde: (richtung: number | null, neigung: number) => void): () => void {
  let absolut = false, versatz: number | null = null;
  const hoere = (e: Event) => {
    const { alpha, beta, gamma, webkitCompassHeading: kompass, absolute, type } = { ...lies(e as Lage) };
    if (alpha === null || beta === null || gamma === null) return;
    const echt = type === 'deviceorientationabsolute' || absolute;
    // Android schickt beide Ereignisse. Nur das mit Kompass zählt, sobald es einmal da war.
    if (echt) absolut = true; else if (absolut) return;
    const b = blick(alpha, beta, gamma, screen.orientation?.angle ?? 0);
    if (kompass !== undefined && kompass >= 0) {
      // iOS zählt alpha ab einer beliebigen Richtung. Der Kompass gilt für die Oberkante und ist nur flach gehalten verlässlich.
      const neu = drehung(blick(alpha, beta, gamma).oben, kompass);
      if (versatz === null) versatz = neu; else if (Math.abs(beta) < 50) versatz += drehung(versatz, neu) * 0.1;
    }
    melde(echt ? b.richtung : versatz === null ? null : rund(b.richtung + versatz), b.neigung);
  };
  const lies = (e: Lage) => ({ alpha: e.alpha, beta: e.beta, gamma: e.gamma, webkitCompassHeading: e.webkitCompassHeading, absolute: e.absolute, type: e.type });
  for (const n of ['deviceorientationabsolute', 'deviceorientation']) addEventListener(n, hoere);
  return () => { for (const n of ['deviceorientationabsolute', 'deviceorientation']) removeEventListener(n, hoere); };
}
