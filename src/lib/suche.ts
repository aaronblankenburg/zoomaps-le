/** Kleinschreibung, Umlaute und Akzente vereinheitlicht: "Löwe", "loewe" und "lowe" treffen gleich. */
export const normal = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/([aou])e/g, '$1').replace(/[^a-z0-9]+/g, ' ').trim();

/** Treffer am Namensanfang zuerst, dann am Wortanfang, dann irgendwo; sonst nach dem Alphabet. */
export function suche<T extends { name: string; bereich: string }>(eintraege: T[], eingabe: string): T[] {
  const q = normal(eingabe);
  const rang = (e: T) => {
    if (!q) return 0;
    const n = normal(e.name);
    if (n.startsWith(q)) return 0;
    if (` ${n}`.includes(` ${q}`)) return 1;
    if (n.includes(q)) return 2;
    return ` ${normal(e.bereich)}`.includes(` ${q}`) ? 3 : -1;
  };
  return eintraege.map((e) => ({ e, r: rang(e) })).filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name, 'de')).map((x) => x.e);
}
