import { haversine, schneideZu } from '../../src/lib/geo.ts';
import { einstufung, punkt, ringe } from './osm.mjs';

/** Alle Wege, auf das Zoogelände (tourism=zoo) zugeschnitten. */
export function ladeWege(osm) {
  const zoo = [...osm.relation.values()].find((r) => r.tags.tourism === 'zoo');
  const [grenze] = ringe(osm, zoo).map((r) => r.map((n) => punkt(osm, n)));

  // ---------- Wege zuschneiden ----------
  // Teilstück = { way, a, b, pa, pb, m }. Am Rand entstehen Schnittknoten "way:index:t".
  // Plätze können auch Multipolygone sein; ihr Außenumriss wirkt wie ein Way mit area=yes.
  const quellen = [...osm.way.values()].filter((w) => w.tags.highway).map((w) => ({ ...w, ref: `way/${w.id}` }));
  for (const r of osm.relation.values()) {
    if (!r.tags.highway || r.tags.type !== 'multipolygon') continue;
    for (const nodes of ringe(osm, r)) quellen.push({ id: r.id, ref: `relation/${r.id}`, nodes, tags: { ...r.tags, area: 'yes' } });
  }
  const wege = [];
  for (const way of quellen) {
    const teile = [];
    for (let i = 1; i < way.nodes.length; i++) {
      const [a, b] = [way.nodes[i - 1], way.nodes[i]];
      const [pa, pb] = [punkt(osm, a), punkt(osm, b)];
      for (const [t0, t1] of schneideZu(pa, pb, grenze)) {
        const auf = (t) => [pa[0] + t * (pb[0] - pa[0]), pa[1] + t * (pb[1] - pa[1])];
        const s = {
          a: t0 === 0 ? a : `${way.id}:${i}:${t0.toFixed(4)}`, b: t1 === 1 ? b : `${way.id}:${i}:${t1.toFixed(4)}`,
          pa: auf(t0), pb: auf(t1),
        };
        s.m = haversine(s.pa, s.pb);
        if (s.m > 0.01) teile.push(s);
      }
    }
    if (!teile.length) continue;
    const w = {
      id: way.id, ref: way.ref, tags: way.tags, teile, klasse: einstufung(way.tags),
      flaeche: way.tags.area === 'yes', m: teile.reduce((x, s) => x + s.m, 0),
      geschnitten: teile.some((s) => typeof s.a === 'string' || typeof s.b === 'string') || teile.length < way.nodes.length - 1,
    };
    for (const s of teile) s.way = w;
    wege.push(w);
  }
  return { wege, grenze, zoo };
}
