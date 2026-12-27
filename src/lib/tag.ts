import { minuten, zooMinuten } from './termine.ts';
import { geoeffnetAm, type Oeffnungszeiten } from './oeffnung.ts';

const datum = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
export const heute = (jetzt: Date) => datum(jetzt);
/** Für welchen Tag eine Auswahl gilt: für heute, nach Zooschluss schon für morgen, außer man ist noch unterwegs. */
export const gilt = (z: Oeffnungszeiten, jetzt: Date, unterwegs: boolean) =>
  datum(!unterwegs && zooMinuten(jetzt) >= minuten(geoeffnetAm(z, jetzt).zu) ? new Date(jetzt.getTime() + 864e5) : jetzt);
