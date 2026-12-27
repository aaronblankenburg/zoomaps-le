import { haversine, clipToZoo } from '../../src/lib/geo.ts';
import { classification, point, rings } from './osm.mjs';

/** All paths, clipped to the zoo grounds (tourism=zoo). */
export function loadPaths(osm) {
  const zoo = [...osm.relation.values()].find((r) => r.tags.tourism === 'zoo');
  const [boundary] = rings(osm, zoo).map((r) => r.map((n) => point(osm, n)));

  // ---------- Clip paths ----------
  // Part = { way, a, b, pa, pb, m }. At the boundary clip vertices "way:index:t" are created.
  // Plazas can also be multipolygons; their outer outline acts like a way with area=yes.
  const sources = [...osm.way.values()].filter((w) => w.tags.highway).map((w) => ({ ...w, ref: `way/${w.id}` }));
  for (const r of osm.relation.values()) {
    if (!r.tags.highway || r.tags.type !== 'multipolygon') continue;
    for (const nodes of rings(osm, r)) sources.push({ id: r.id, ref: `relation/${r.id}`, nodes, tags: { ...r.tags, area: 'yes' } });
  }
  const paths = [];
  for (const way of sources) {
    const parts = [];
    for (let i = 1; i < way.nodes.length; i++) {
      const [a, b] = [way.nodes[i - 1], way.nodes[i]];
      const [pa, pb] = [point(osm, a), point(osm, b)];
      for (const [t0, t1] of clipToZoo(pa, pb, boundary)) {
        const pointAt = (t) => [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1])];
        const s = {
          a: t0 === 0 ? a : `${way.id}:${i}:${t0.toFixed(4)}`, b: t1 === 1 ? b : `${way.id}:${i}:${t1.toFixed(4)}`,
          pa: pointAt(t0), pb: pointAt(t1),
        };
        s.m = haversine(s.pa, s.pb);
        if (s.m > 0.01) parts.push(s);
      }
    }
    if (!parts.length) continue;
    const w = {
      id: way.id, ref: way.ref, tags: way.tags, parts, accessClass: classification(way.tags),
      areaFeature: way.tags.area === 'yes', m: parts.reduce((x, s) => x + s.m, 0),
      clipped: parts.some((s) => typeof s.a === 'string' || typeof s.b === 'string') || parts.length < way.nodes.length - 1,
    };
    for (const s of parts) s.way = w;
    paths.push(w);
  }
  return { paths, boundary, zoo };
}
