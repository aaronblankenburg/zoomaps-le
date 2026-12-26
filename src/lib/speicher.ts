/** Einstellungen und Merkliste, nur auf diesem Gerät. Ohne eigene Wahl wird nichts gespeichert. */
export interface Gespeichert { sprache?: 'de' | 'en'; kontrast?: boolean; rollen?: boolean; merkliste?: string[]; tour?: { halte: string[][]; nr: number; vorschau?: boolean } }
const SCHLUESSEL = 'zoopfad';

export function lies(): Gespeichert {
  try { const g: unknown = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}'); return g && typeof g === 'object' ? g : {}; } catch { return {}; }
}
export function merke(neu: Gespeichert) {
  // Leere Werte entfallen, damit nach dem Löschen wirklich nichts übrig bleibt.
  const g = Object.fromEntries(Object.entries({ ...lies(), ...neu }).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length)));
  try { if (Object.keys(g).length) localStorage.setItem(SCHLUESSEL, JSON.stringify(g)); else localStorage.removeItem(SCHLUESSEL); } catch { /* privater Modus */ }
}
