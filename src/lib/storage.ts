import openingHours from '../../data/opening-hours.json' with { type: 'json' };
import { validDay, today } from './day.ts';
import type { Point } from './geo.ts';

/** What to continue with after closing the app. One's own position is never in it, only the fact that it was the start. */
export interface Snapshot { start?: string; startPoint?: Point; provisional?: boolean; target?: string; targetPoint?: Point; groups?: string[]; view?: [number, number, number]; follow?: boolean }
/** On this device only. Without a choice of one's own nothing is stored. */
export interface Saved {
  // Settings, permanent
  language?: 'de' | 'en'; contrast?: boolean; stepFree?: boolean; planning?: { sessions?: boolean; exit?: boolean };
  // Zoo visit, valid for the day only
  day?: string; wishlist?: string[]; seen?: string[]; tour?: { stops: string[][]; index: number; preview?: boolean; sessions?: (number | null)[] }; snapshot?: Snapshot;
}
/** Former name of the app. Kept, so that saved tours survive the renaming. */
const STORAGE_KEY = 'zoopfad-le';
// Key of earlier versions with German field names. Its settings are not carried over.
try { globalThis.localStorage?.removeItem('zoopfad'); } catch { /* private mode */ }

function raw(): Saved {
  try { const g: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}'); return g && typeof g === 'object' ? g : {}; } catch { return {}; }
}
/** Saved zoo visit from an earlier day. */
export const isExpired = () => { const { day } = raw(); return !!day && day < today(new Date(Date.now())); };

export function loadSaved(): Saved {
  const g = raw();
  if (g.day && g.day >= today(new Date(Date.now()))) return g;
  const { day: _day, wishlist: _wishlist, seen: _seen, tour: _tour, snapshot: _snapshot, ...remaining } = g;
  return remaining;
}
export function saveState(fresh: Saved) {
  const { day: _, ...rest } = { ...loadSaved(), ...fresh };
  // Drop empty values, so that nothing at all is left after clearing.
  const g = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as Saved;
  if (g.wishlist || g.seen || g.tour || g.snapshot) g.day = validDay(openingHours, new Date(Date.now()), !!g.tour && !g.tour.preview);
  try { if (Object.keys(g).length) localStorage.setItem(STORAGE_KEY, JSON.stringify(g)); else localStorage.removeItem(STORAGE_KEY); } catch { /* private mode */ }
}
