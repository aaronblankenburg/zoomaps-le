import { HINTS, NAMES, TEXTS } from './english.ts';
import { loadSaved } from './lib/storage.ts';

/** One's own choice before the browser language. Everything except German gets English. */
export const isEnglish = (loadSaved().language ?? (/^de\b/i.test(navigator.language) ? 'de' : 'en')) === 'en';

/** The German text is the key. {0}, {1} … are replaced by the values. */
export function t(text: string, ...values: (string | number)[]): string {
  return ((isEnglish && (TEXTS[text] ?? NAMES[text])) || text).replace(/\{(\d)\}/g, (_, i: string) => String(values[Number(i)]));
}
export const tHint = (h: string) => (isEnglish ? HINTS.reduce((s, [de, en]) => s.replaceAll(de, en), h) : h);

/** Translates the static page once at startup. */
export function translatePage() {
  if (!isEnglish) return;
  document.documentElement.lang = 'en';
  document.title = t(document.title);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const k = walker.currentNode, s = k.nodeValue!.trim(); if (s) k.nodeValue = k.nodeValue!.replace(s, t(s)); }
  for (const a of ['aria-label', 'title', 'placeholder']) for (const e of document.querySelectorAll(`[${a}]`)) e.setAttribute(a, t(e.getAttribute(a)!));
}
