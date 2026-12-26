const ohneAkzente = (s: string) => s.replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const ausgeschrieben = (s: string) => ohneAkzente(s.toLowerCase().normalize('NFC').replace(/[äöü]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[c]!));
const verkuerzt = (s: string) => ohneAkzente(s.toLowerCase());

/** Treffer am Namensanfang zuerst, dann am Wortanfang, dann irgendwo; sonst nach dem Alphabet. */
export function suche<T extends { name: string; bereich: string }>(eintraege: T[], eingabe: string): T[] {
  const q = ausgeschrieben(eingabe);
  const rangIn = (n: string, bereich: string) => {
    if (n.startsWith(q)) return 0;
    if (` ${n}`.includes(` ${q}`)) return 1;
    if (n.includes(q)) return 2;
    return ` ${bereich}`.includes(` ${q}`) ? 3 : 9;
  };
  // "Löwe" ist als "löwe", "loewe" und "lowe" zu finden.
  const rang = (e: T) => {
    const r = Math.min(...[ausgeschrieben, verkuerzt].map((f) => rangIn(f(e.name), f(e.bereich))));
    return r === 9 ? -1 : r;
  };
  return eintraege.map((e) => ({ e, r: rang(e) })).filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name, 'de')).map((x) => x.e);
}
