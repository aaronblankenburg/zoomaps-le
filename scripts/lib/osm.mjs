import { readFile } from 'node:fs/promises';

export async function ladeOsm(url = new URL('../../data/osm/overpass-roh.json', import.meta.url)) {
  const roh = JSON.parse(await readFile(url, 'utf8'));
  const osm = { stand: roh.osm3s.timestamp_osm_base, node: new Map(), way: new Map(), relation: new Map() };
  for (const e of roh.elements) osm[e.type].set(e.id, { ...e, tags: e.tags ?? {} });
  return osm;
}

export const punkt = (osm, id) => {
  const n = osm.node.get(id);
  return n && [n.lon, n.lat];
};

/** Setzt Ways einer Rolle zu geschlossenen Ringen aus Node-IDs zusammen. */
export function ringe(osm, relation, rolle = 'outer') {
  const rest = relation.members
    .filter((m) => m.type === 'way' && (m.role || 'outer') === rolle)
    .map((m) => [...(osm.way.get(m.ref)?.nodes ?? [])]).filter((n) => n.length);
  const fertig = [];
  while (rest.length) {
    const ring = rest.shift();
    while (ring[0] !== ring.at(-1)) {
      const i = rest.findIndex((s) => s[0] === ring.at(-1) || s.at(-1) === ring.at(-1));
      if (i < 0) throw new Error(`Relation ${relation.id}: Ring nicht geschlossen`);
      const [s] = rest.splice(i, 1);
      ring.push(...(s[0] === ring.at(-1) ? s : s.reverse()).slice(1));
    }
    fertig.push(ring);
  }
  return fertig;
}

const FUSS_JA = new Set(['yes', 'designated', 'permissive', 'customers']);

/** besucher | zweifel | gesperrt, nur anhand der Tags. */
export function einstufung(tags) {
  const zu = ['private', 'no'].includes(tags.access) || ['private', 'no'].includes(tags.foot);
  if (zu) return FUSS_JA.has(tags.foot) ? 'zweifel' : 'gesperrt';
  if (['footway', 'path', 'steps', 'pedestrian', 'corridor'].includes(tags.highway)) return 'besucher';
  return FUSS_JA.has(tags.foot) || FUSS_JA.has(tags.access) ? 'besucher' : 'zweifel';
}
