import { HINWEISE, NAMEN, TEXTE } from './englisch.ts';
import { lies } from './lib/speicher.ts';

/** Eigene Wahl vor Browsersprache. Alles außer Deutsch bekommt Englisch. */
export const englisch = (lies().sprache ?? (/^de\b/i.test(navigator.language) ? 'de' : 'en')) === 'en';

/** Deutscher Text ist der Schlüssel. {0}, {1} … werden durch die Werte ersetzt. */
export function t(text: string, ...werte: (string | number)[]): string {
  return ((englisch && (TEXTE[text] ?? NAMEN[text])) || text).replace(/\{(\d)\}/g, (_, i: string) => String(werte[Number(i)]));
}
export const tHinweis = (h: string) => (englisch ? HINWEISE.reduce((s, [de, en]) => s.replaceAll(de, en), h) : h);

/** Übersetzt die feste Seite einmal beim Start. */
export function uebersetzeSeite() {
  if (!englisch) return;
  document.documentElement.lang = 'en';
  document.title = t(document.title);
  const lauf = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (lauf.nextNode()) { const k = lauf.currentNode, s = k.nodeValue!.trim(); if (s) k.nodeValue = k.nodeValue!.replace(s, t(s)); }
  for (const a of ['aria-label', 'title', 'placeholder']) for (const e of document.querySelectorAll(`[${a}]`)) e.setAttribute(a, t(e.getAttribute(a)!));
}
