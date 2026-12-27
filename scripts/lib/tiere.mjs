// Gemeinsames für alles, was data/tiere.json und data/einrichtungen.json schreibt.
import { rename, writeFile } from 'node:fs/promises';
import { haversine, imRing, projiziere } from '../../src/lib/geo.ts';
import { GONDWANALAND, EINGANG, begehbar, naechsteKante } from './graph.mjs';
import { punkt } from './osm.mjs';

export const TIERE = new URL('../../data/tiere.json', import.meta.url);
export const EINRICHTUNGEN = new URL('../../data/einrichtungen.json', import.meta.url);
/** Sätze, die nur gelten, solange niemand den Ort von Hand gesetzt hat. */
export const NACHBAR = 'Standort nur ungefähr, aus der Nachbarschaft im Zooplan abgeleitet.';
export const HALLE = 'In der Halle Gondwanaland.';
export const HALLENPLATZ = 'Platz in der Halle nur ungefähr.';

/** Ein Punkt je Zeile, damit Änderungen im Diff lesbar bleiben. */
export async function schreibe(datei, eintraege) {
  const liste = (l) => (l.length ? `[\n${l.map((s) => `   ${JSON.stringify(s)}`).join(',\n')}\n  ]` : '[]');
  const zeile = (t) => ` {\n${Object.entries(t).map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? liste(v) : JSON.stringify(v)}`).join(',\n')}\n }`;
  // Erst daneben schreiben: ein Abbruch darf die von Hand gepflegte Datei nicht halb hinterlassen.
  const neben = new URL(`${datei.href}.neu`);
  const art = datei === TIERE ? 'tiere' : 'einrichtungen';
  await writeFile(neben, `{\n"${art}": [\n${eintraege.map(zeile).join(',\n')}\n]\n}\n`);
  await rename(neben, datei);
}

/**
 * Wege, an denen Sichtpunkte liegen dürfen: offen und vom Eingang erreichbar. Was in Gondwanaland liegt,
 * gehört an einen Weg in der Halle, alles andere an einen draußen, sonst führte die Route hinter die Wand.
 */
export function wegfinder(osm, graph) {
  const halle = osm.way.get(GONDWANALAND).nodes.map((n) => punkt(osm, n));
  const inHalle = (p) => imRing(p, halle);
  const da = begehbar(graph, EINGANG);
  const offen = (k) => !k.gesperrt && da.has(k.von) && da.has(k.nach);
  const draussen = (k) => offen(k) && !k.geometrie.some(inHalle);
  const drinnen = (k) => offen(k) && k.geometrie.every(inHalle);
  // Ohne Treppen erreichbare Wege gehen vor: ein Weg oben auf einem Bauwerk liegt sonst scheinbar am nächsten.
  const eben = begehbar({ kanten: graph.kanten.filter((k) => !k.treppe) }, EINGANG);
  const einrasten = (p, innen = inHalle(p)) => naechsteKante(graph, p, innen ? drinnen : draussen);
  const naechster = (p, innen = inHalle(p)) => {
    const b = naechsteKante(graph, p, (k) => (innen ? drinnen : draussen)(k) && !k.treppe && eben.has(k.von) && eben.has(k.nach));
    return b.abstand <= 30 ? b : einrasten(p, innen);
  };
  return { draussen, naechster, einrasten, innen: inHalle };
}

/** Mit 60 m Spielraum: Kongresshalle, Palmensaal und Zooshop liegen am Rand oder knapp außerhalb der OSM-Fläche. */
export const imZoo = (p, grenze) => imRing(p, grenze) || grenze.some((q, i) => i && projiziere(p, grenze[i - 1], q).abstand <= 60);

const alsPunkt = (p, rest) => ({ lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), ...rest });

/** Platz für einen zusätzlichen Sichtpunkt: möglichst nah an p, aber nicht auf einem vorhandenen, sonst fiele er als doppelt weg. */
function freierPlatz(p, andere, wege) {
  for (let r = 0; r <= 60; r += 4) for (let i = 0; i < (r ? 8 : 1); i++) {
    const w = (i * Math.PI) / 4, q = wege.einrasten([p[0] + (r * Math.sin(w)) / 69450, p[1] + (r * Math.cos(w)) / 111195], wege.innen(p)).punkt;
    if (andere.every((a) => haversine(q, [a.lon, a.lat]) >= 4)) return q;
  }
  throw new Error('Hier ist kein Platz für einen weiteren Sichtpunkt. Bitte die Karte verschieben.');
}

/**
 * Änderung aus dem Bearbeitungsmodus. a: { id, orte?, sichtpunkte?, geprueft?, zurueck? }
 * Punkte sind { lat, lon, geprueft, hand?, neu?, vorschlag? }; neu = gerade verschoben, dazu = mit „+ Sichtpunkt“ angelegt.
 */
export function aendere(t, a, { grenze, wege }) {
  const pruefe = (l) => {
    if (!Array.isArray(l) || l.length > 20) throw new Error('Ungültige Punktliste');
    for (const s of l) {
      if (!Number.isFinite(s?.lat) || !Number.isFinite(s?.lon)) throw new Error('Ungültige Koordinate');
      if (!imZoo([s.lon, s.lat], grenze)) throw new Error('Der Punkt liegt außerhalb des Zoos');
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
    if (!a.sichtpunkte.length) throw new Error('Mindestens ein Sichtpunkt muss bleiben');
    // Verschobene Punkte rasten auf dem nächsten offenen Weg ein, sonst gäbe es keine Route dorthin.
    s = pruefe(a.sichtpunkte).map((x) => {
      const p = [x.lon, x.lat];
      return fertig(x, x.dazu ? freierPlatz(p, a.sichtpunkte.filter((y) => y !== x), wege) : x.neu ? (x.vorschlag ? wege.naechster(p, t.hinweis.includes(HALLE) || undefined) : wege.einrasten(p)).punkt : p);
    }).filter((x, i, l) => l.findIndex((y) => haversine([x.lon, x.lat], [y.lon, y.lat]) < 1) === i);
  }
  if (typeof a.geprueft === 'boolean') [o, s] = [o, s].map((l) => l?.map((x) => ({ ...x, geprueft: a.geprueft })));
  const hinweis = [NACHBAR, HALLENPLATZ].reduce((h, satz) => h.replace(satz, ''), t.hinweis).replace(/\s+/g, ' ').trim();
  return mit(hinweis, o, s);
}
