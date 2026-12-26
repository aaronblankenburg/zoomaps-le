// Gemeinsames für alles, was data/tiere.json schreibt.
import { rename, writeFile } from 'node:fs/promises';
import { haversine, imRing } from '../../src/lib/geo.ts';
import { GONDWANALAND, EINGANG, begehbar, naechsteKante } from './graph.mjs';
import { punkt } from './osm.mjs';

export const TIERE = new URL('../../data/tiere.json', import.meta.url);
/** Sätze, die nur gelten, solange niemand den Ort von Hand gesetzt hat. */
export const NACHBAR = 'Standort nur ungefähr, aus der Nachbarschaft im Zooplan abgeleitet.';
export const HALLENPLATZ = 'Platz in der Halle nur ungefähr.';

/** Ein Punkt je Zeile, damit Änderungen im Diff lesbar bleiben. */
export async function schreibeTiere(tiere) {
  const liste = (l) => (l.length ? `[\n${l.map((s) => `   ${JSON.stringify(s)}`).join(',\n')}\n  ]` : '[]');
  const zeile = (t) => ` {\n${Object.entries(t).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? liste(v) : JSON.stringify(v)}`).join(',\n')}\n }`;
  // Erst daneben schreiben: ein Abbruch darf die von Hand gepflegte Datei nicht halb hinterlassen.
  const neben = new URL('./tiere.json.neu', TIERE);
  await writeFile(neben, `{\n"tiere": [\n${tiere.map(zeile).join(',\n')}\n]\n}\n`);
  await rename(neben, TIERE);
}

/** Wege, an denen Sichtpunkte liegen dürfen: offen, vom Eingang erreichbar, außerhalb von Gondwanaland. */
export function wegfinder(osm, graph) {
  const halle = osm.way.get(GONDWANALAND).nodes.map((n) => punkt(osm, n));
  const da = begehbar(graph, EINGANG);
  const nutzbar = (k) => !k.gesperrt && da.has(k.von) && da.has(k.nach) && !k.geometrie.some((p) => imRing(p, halle));
  // Ohne Treppen erreichbare Wege gehen vor: ein Weg oben auf einem Bauwerk liegt sonst scheinbar am nächsten.
  const eben = begehbar({ kanten: graph.kanten.filter((k) => !k.treppe) }, EINGANG);
  const naechster = (p) => {
    const b = naechsteKante(graph, p, (k) => nutzbar(k) && !k.treppe && eben.has(k.von) && eben.has(k.nach));
    return b.abstand <= 30 ? b : naechsteKante(graph, p, nutzbar);
  };
  return { nutzbar, naechster };
}

const alsPunkt = (p, rest) => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), ...rest });

/**
 * Änderung aus dem Bearbeitungsmodus. a: { id, orte?, sichtpunkte?, geprueft?, zurueck? }
 * Punkte sind { lat, lon, geprueft, hand?, neu?, vorschlag? }; neu = gerade verschoben.
 */
export function aendere(t, a, { grenze, graph, wege }) {
  const pruefe = (l) => {
    if (!Array.isArray(l) || l.length > 20) throw new Error('Ungültige Punktliste');
    for (const s of l) {
      if (!Number.isFinite(s?.lat) || !Number.isFinite(s?.lon)) throw new Error('Ungültige Koordinate');
      if (!imRing([s.lon, s.lat], grenze)) throw new Error('Der Punkt liegt außerhalb des Zoos');
    }
    return l;
  };
  const fertig = (s, p = [s.lon, s.lat]) => alsPunkt(p, { geprueft: !s.neu && s.geprueft === true, ...((s.neu || s.hand) && { hand: true }) });
  const { orte, sichtpunkte, ...kopf } = t;
  const mit = (h, o, s) => ({ ...kopf, hinweis: h, ...(o?.length && { orte: o }), sichtpunkte: s });
  if (a.zurueck) {
    const { hinweis, orte: o, sichtpunkte: s } = a.zurueck;
    if (typeof hinweis !== 'string') throw new Error('Ungültiger Hinweis');
    return mit(hinweis, o && pruefe(o).map((x) => fertig(x)), pruefe(s).map((x) => fertig(x)));
  }
  let o = a.orte ? pruefe(a.orte).map((s) => fertig(s)) : orte;
  let s = sichtpunkte;
  if (a.sichtpunkte) {
    if (t.ziel) throw new Error('Dieses Tier führt zum Eingang der Halle und hat keine eigenen Sichtpunkte');
    if (!a.sichtpunkte.length) throw new Error('Mindestens ein Sichtpunkt muss bleiben');
    // Verschobene Punkte rasten auf dem nächsten offenen Weg ein, sonst gäbe es keine Route dorthin.
    s = pruefe(a.sichtpunkte).map((x) => {
      const p = [x.lon, x.lat];
      return fertig(x, x.neu ? (x.vorschlag ? wege.naechster(p) : naechsteKante(graph, p, wege.nutzbar)).punkt : p);
    }).filter((x, i, l) => l.findIndex((y) => haversine([x.lon, x.lat], [y.lon, y.lat]) < 1) === i);
  }
  if (typeof a.geprueft === 'boolean') [o, s] = [o, s].map((l) => l?.map((x) => ({ ...x, geprueft: a.geprueft })));
  const hinweis = [NACHBAR, HALLENPLATZ].reduce((h, satz) => h.replace(satz, ''), t.hinweis).replace(/\s+/g, ' ').trim();
  return mit(hinweis, o, s);
}
