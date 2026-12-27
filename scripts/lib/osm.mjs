import { readFile } from 'node:fs/promises';

export async function loadOsm(url = new URL('../../data/osm/overpass-raw.json', import.meta.url)) {
  const raw = JSON.parse(await readFile(url, 'utf8'));
  const osm = { asOf: raw.osm3s.timestamp_osm_base, node: new Map(), way: new Map(), relation: new Map() };
  for (const e of raw.elements) osm[e.type].set(e.id, { ...e, tags: e.tags ?? {} });
  return osm;
}

export const point = (osm, id) => {
  const n = osm.node.get(id);
  return n && [n.lon, n.lat];
};

/** Joins the ways of one role into closed rings of node ids. */
export function rings(osm, relation, roleName = 'outer') {
  const rest = relation.members
    .filter((m) => m.type === 'way' && (m.role || 'outer') === roleName)
    .map((m) => [...(osm.way.get(m.ref)?.nodes ?? [])]).filter((n) => n.length);
  const done = [];
  while (rest.length) {
    const ring = rest.shift();
    while (ring[0] !== ring.at(-1)) {
      const i = rest.findIndex((s) => s[0] === ring.at(-1) || s.at(-1) === ring.at(-1));
      if (i < 0) throw new Error(`Relation ${relation.id}: ring not closed`);
      const [s] = rest.splice(i, 1);
      ring.push(...(s[0] === ring.at(-1) ? s : s.reverse()).slice(1));
    }
    done.push(ring);
  }
  return done;
}

const FOOT_YES = new Set(['yes', 'designated', 'permissive', 'customers']);

/** visitor | doubtful | blocked, judged by the tags only. */
export function classification(tags) {
  const noAccess = ['private', 'no'].includes(tags.access) || ['private', 'no'].includes(tags.foot);
  if (noAccess) return FOOT_YES.has(tags.foot) ? 'doubtful' : 'blocked';
  if (['footway', 'path', 'steps', 'pedestrian', 'corridor'].includes(tags.highway)) return 'visitor';
  return FOOT_YES.has(tags.foot) || FOOT_YES.has(tags.access) ? 'visitor' : 'doubtful';
}
