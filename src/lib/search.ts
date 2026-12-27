const withoutAccents = (s: string) => s.replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const spelledOut = (s: string) => withoutAccents(s.toLowerCase().normalize('NFC').replace(/[äöü]/g, (c) => ({ ä: 'ae', ö: 'oe', ü: 'ue' })[c]!));
const shortened = (s: string) => withoutAccents(s.toLowerCase());

/** Hits at the start of the name first, then at the start of a word, then anywhere; otherwise alphabetical. */
export function search<T extends { name: string; zone: string }>(entriesList: T[], input: string): T[] {
  const q = spelledOut(input);
  const rankIn = (n: string, zone: string) => {
    if (n.startsWith(q)) return 0;
    if (` ${n}`.includes(` ${q}`)) return 1;
    if (n.includes(q)) return 2;
    return ` ${zone}`.includes(` ${q}`) ? 3 : 9;
  };
  // "Löwe" can be found as "löwe", "loewe" and "lowe".
  const rank = (e: T) => {
    const r = Math.min(...[spelledOut, shortened].map((f) => rankIn(f(e.name), f(e.zone))));
    return r === 9 ? -1 : r;
  };
  return entriesList.map((e) => ({ e, r: rank(e) })).filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name, 'de')).map((x) => x.e);
}
