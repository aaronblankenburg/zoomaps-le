import oeffnung from '../../data/oeffnungszeiten.json' with { type: 'json' };
import { gilt, heute } from './tag.ts';
import type { Punkt } from './geo.ts';

/** Womit man nach dem Schließen der App weitermacht. Der eigene Standort steht nie darin, nur dass er der Start war. */
export interface Stand { start?: string; startPunkt?: Punkt; vorlaeufig?: boolean; ziel?: string; gruppen?: string[]; sicht?: [number, number, number]; folge?: boolean }
/** Nur auf diesem Gerät. Ohne eigene Wahl wird nichts gespeichert. */
export interface Gespeichert {
  // Einstellungen, bleiben
  sprache?: 'de' | 'en'; kontrast?: boolean; rollen?: boolean; planung?: { termine?: boolean; ausgang?: boolean };
  // Zoobesuch, gilt nur für den Tag
  tag?: string; merkliste?: string[]; gesehen?: string[]; tour?: { halte: string[][]; nr: number; vorschau?: boolean; termine?: (number | null)[] }; stand?: Stand;
}
const SCHLUESSEL = 'zoopfad';

function roh(): Gespeichert {
  try { const g: unknown = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}'); return g && typeof g === 'object' ? g : {}; } catch { return {}; }
}
/** Gemerkter Zoobesuch von einem früheren Tag. */
export const abgelaufen = () => { const { tag } = roh(); return !!tag && tag < heute(new Date(Date.now())); };

export function lies(): Gespeichert {
  const g = roh();
  if (g.tag && g.tag >= heute(new Date(Date.now()))) return g;
  const { tag: _t, merkliste: _m, gesehen: _g, tour: _r, stand: _s, ...bleibt } = g;
  return bleibt;
}
export function merke(neu: Gespeichert) {
  const { tag: _, ...alles } = { ...lies(), ...neu };
  // Leere Werte entfallen, damit nach dem Löschen wirklich nichts übrig bleibt.
  const g = Object.fromEntries(Object.entries(alles).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as Gespeichert;
  if (g.merkliste || g.gesehen || g.tour || g.stand) g.tag = gilt(oeffnung, new Date(Date.now()), !!g.tour && !g.tour.vorschau);
  try { if (Object.keys(g).length) localStorage.setItem(SCHLUESSEL, JSON.stringify(g)); else localStorage.removeItem(SCHLUESSEL); } catch { /* privater Modus */ }
}
