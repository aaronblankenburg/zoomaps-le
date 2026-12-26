import { haversine, imRing, projiziere, schnitt } from '../../src/lib/geo.ts';

export const EINGANG = 2419480991; // entrance=main am Haupteingang
export const AUSGANG = 3983731742; // Drehkreuz exit=yes
export const GONDWANALAND = 760560327;

const KORREKTUR_TOLERANZ_M = 2;
const ANSCHLUSS_M = 5;
const FELDER = ['treppe', 'innen', 'einbahn', 'gesperrt', 'saisonal', 'belag'];
const BELAEGE = ['fest', 'kies', 'rau', 'ungeeignet', 'unbekannt'];

/** Wie gut ein Weg mit Rollstuhl oder Kinderwagen rollt, nur nach OSM. Steigungen sind dort kaum erfasst. */
export function belag(t) {
  if (t['bridge:structure'] === 'simple-suspension' || t.wheelchair === 'no') return 'ungeeignet';
  if (/^(woodchips|sett|cobblestone|unhewn_cobblestone|grass|grass_paver|sand|earth|dirt|ground|mud|pebblestone)$/.test(t.surface) || /^(bad|very_bad|horrible)$/.test(t.smoothness)) return 'rau';
  if (/^(gravel|fine_gravel|unpaved)$/.test(t.surface)) return 'kies';
  return t.surface ? 'fest' : 'unbekannt';
}

/** Kantenattribute eines Wegs aus seinen OSM-Tags. einbahn: 0 = beide, 1 = in Zeichenrichtung, -1 = dagegen. */
export function attribute(w, { notausgaenge = new Set() } = {}) {
  const t = w.tags;
  let grund = null;
  if (w.klasse === 'gesperrt') grund = 'laut OSM nicht für Besucher';
  else if (w.klasse === 'zweifel') grund = 'Zugang für Besucher ungeklärt';
  else if (w.teile.some((s) => notausgaenge.has(s.a) || notausgaenge.has(s.b))) grund = 'Notausgang';
  const richtung = t['oneway:foot'] ?? t.oneway;
  return {
    treppe: t.highway === 'steps',
    innen: t.indoor === 'yes' || t.tunnel === 'building_passage' || (t.tunnel === 'yes' && t.level !== undefined),
    einbahn: richtung === 'yes' ? 1 : richtung === '-1' ? -1 : 0,
    gesperrt: grund !== null,
    saisonal: false,
    belag: belag(t),
    ...(grund && { grund }),
  };
}

const mitte = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Gibt zwei Wegen auf gleicher Ebene an jedem Schnitt ohne gemeinsamen Punkt einen Knoten. */
function verknuepfe(v, w, name) {
  if ((v.tags.layer ?? '0') !== (w.tags.layer ?? '0')) return;
  let n = 0;
  for (let i = 0; i < w.teile.length; i++) for (let j = 0; j < v.teile.length; j++) {
    const s = w.teile[i], r = v.teile[j];
    if ([r.a, r.b].includes(s.a) || [r.a, r.b].includes(s.b)) continue;
    const t = schnitt(s.pa, s.pb, r.pa, r.pb);
    if (t === null) continue;
    const c = [s.pa[0] + t * (s.pb[0] - s.pa[0]), s.pa[1] + t * (s.pb[1] - s.pa[1])];
    const nah = (x) => [[x.a, x.pa], [x.b, x.pb]].find(([, p]) => haversine(p, c) < 0.3);
    const [ws, rs] = [nah(s), nah(r)];
    if (ws && rs) continue;
    const [id, p] = ws ?? rs ?? [`${name}-${n++}`, c];
    const teile = (x) => [{ ...x, b: id, pb: p, m: haversine(x.pa, p) }, { ...x, a: id, pa: p, m: haversine(p, x.pb) }];
    if (!rs) v.teile.splice(j, 1, ...teile(r));
    if (!ws) { w.teile.splice(i, 1, ...teile(s)); j = -1; }
  }
}

/** Kürzeste Wege über einen Platz: Sichtlinien zwischen den Ecken, die weder den Umriss noch ein Hindernis schneiden. */
export function querverbindungen(ring, zugaenge, hindernisse = []) {
  const ids = ring.slice(0, -1).map((r) => r.id);
  const c = ring.map((r) => r.c);
  const pos = new Map(ring.map((r) => [r.id, r.c]));
  const schneidet = (p, q, linie) => linie.some((x, i) => {
    if (!i) return false;
    const t = schnitt(p, q, linie[i - 1], x), u = schnitt(linie[i - 1], x, p, q);
    return t !== null && t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6;
  });
  const frei = (p, q) => {
    if (schneidet(p, q, c)) return false;
    // Ecken liegen auf dem Umriss, deshalb mehrere Punkte der Strecke prüfen.
    for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const m = [p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])];
      if (!imRing(m, c) || hindernisse.some((h) => imRing(m, h))) return false;
    }
    return !hindernisse.some((h) => schneidet(p, q, h));
  };
  const nachbarn = new Map(ids.map((i) => [i, new Map()]));
  const setze = (a, b, umriss) => {
    const m = haversine(pos.get(a), pos.get(b));
    if (a === b || m < 0.01) return;
    nachbarn.get(a).set(b, { m, umriss });
    nachbarn.get(b).set(a, { m, umriss });
  };
  for (let i = 0; i < ids.length; i++) for (let j = i + 2; j < ids.length; j++) {
    if (frei(pos.get(ids[i]), pos.get(ids[j]))) setze(ids[i], ids[j], false);
  }
  for (let i = 1; i < ring.length; i++) setze(ring[i - 1].id, ring[i].id, true);

  const genutzt = new Map();
  for (const start of zugaenge) {
    const d = new Map([[start, 0]]), vor = new Map(), offen = new Set([start]);
    while (offen.size) {
      const k = [...offen].reduce((x, y) => (d.get(x) <= d.get(y) ? x : y));
      offen.delete(k);
      for (const [n, { m }] of nachbarn.get(k)) if (d.get(k) + m < (d.get(n) ?? Infinity) - 1e-9) {
        d.set(n, d.get(k) + m); vor.set(n, k); offen.add(n);
      }
    }
    for (let k of zugaenge) while (vor.has(k)) {
      const v = vor.get(k);
      if (!nachbarn.get(k).get(v).umriss) genutzt.set([k, v].map(String).sort().join('|'), [v, k]);
      k = v;
    }
  }
  return [...genutzt.values()];
}

/** Fügt an der nächsten Stelle des Netzes einen Knoten ein und liefert ihn. */
function schliesseAn(wege, p, name) {
  let b = { abstand: Infinity };
  for (const w of wege) w.teile.forEach((s, i) => {
    const pr = projiziere(p, s.pa, s.pb);
    if (pr.abstand < b.abstand) b = { ...pr, w, s, i };
  });
  if (b.abstand > ANSCHLUSS_M) return null;
  if (haversine(b.punkt, b.s.pa) < 0.5) return { id: b.s.a, c: b.s.pa };
  if (haversine(b.punkt, b.s.pb) < 0.5) return { id: b.s.b, c: b.s.pb };
  const neu = { id: name, c: b.punkt };
  const { s } = b;
  b.w.teile.splice(b.i, 1,
    { ...s, b: name, pb: b.punkt, m: haversine(s.pa, b.punkt) },
    { ...s, a: name, pa: b.punkt, m: haversine(b.punkt, s.pb) });
  return neu;
}

/**
 * Wendet data/korrekturen.geojson an. Zugeordnet wird über die Geometrie, nicht über
 * Way-IDs: OSM-Bearbeiter teilen Ways, und eine Sperrung darf dabei nicht still verschwinden.
 */
export function korrigiere(wege, korrekturen) {
  korrekturen.features.forEach((f, nr) => {
    const p = f.properties ?? {};
    const wo = `Korrektur ${nr + 1} (${p.hinweis ?? 'ohne Hinweis'})`;
    if (!p.hinweis) throw new Error(`${wo}: "hinweis" fehlt`);
    if (f.geometry?.type !== 'LineString' || f.geometry.coordinates.length < 2) throw new Error(`${wo}: LineString erwartet`);
    const werte = Object.fromEntries(FELDER.filter((k) => k in p).map((k) => [k, p[k]]));
    for (const [k, v] of Object.entries(werte)) {
      if (k === 'belag' ? !BELAEGE.includes(v) : k === 'einbahn' ? ![0, 1, -1].includes(v) : typeof v !== 'boolean') throw new Error(`${wo}: ungültiger Wert für ${k}`);
    }
    const c = f.geometry.coordinates;
    if (p.aktion === 'neu') {
      const enden = [c[0], c.at(-1)].map((q, i) => schliesseAn(wege, q, `k${nr + 1}:${i}`));
      if (!enden[0] && !enden[1]) throw new Error(`${wo}: kein Ende liegt höchstens ${ANSCHLUSS_M} m vom Wegenetz entfernt`);
      const punkte = c.map((q, i) => ({ id: `k${nr + 1}:p${i}`, c: q }));
      if (enden[0]) punkte[0] = enden[0];
      if (enden[1]) punkte[punkte.length - 1] = enden[1];
      const w = { ref: `korrektur/${nr + 1}`, tags: {}, teile: [], attr: { treppe: false, innen: false, einbahn: 0, gesperrt: false, saisonal: false, belag: 'unbekannt', ...werte } };
      for (let i = 1; i < punkte.length; i++) {
        const [a, b] = [punkte[i - 1], punkte[i]];
        const m = haversine(a.c, b.c);
        if (m > 0.01) w.teile.push({ a: a.id, b: b.id, pa: a.c, pb: b.c, m, attr: w.attr });
      }
      wege.push(w);
    } else if (p.aktion === 'aendern') {
      if (!Object.keys(werte).length) throw new Error(`${wo}: keine Attribute angegeben`);
      const nah = (q) => c.some((x, i) => i && projiziere(q, c[i - 1], x).abstand <= KORREKTUR_TOLERANZ_M);
      let treffer = 0;
      for (const w of wege) for (const s of w.teile) {
        if (!nah(s.pa) || !nah(s.pb) || !nah(mitte(s.pa, s.pb))) continue;
        // Einbahn gilt in Richtung der gezeichneten Korrektur, nicht des OSM-Wegs.
        const eigene = { ...werte };
        if (werte.einbahn) {
          const lage = (q) => {
            let weg = 0, best = { abstand: Infinity, m: 0 };
            for (let i = 1; i < c.length; i++) {
              const pr = projiziere(q, c[i - 1], c[i]), m = haversine(c[i - 1], c[i]);
              if (pr.abstand < best.abstand) best = { abstand: pr.abstand, m: weg + pr.t * m };
              weg += m;
            }
            return best.m;
          };
          if (lage(s.pb) < lage(s.pa)) eigene.einbahn = -werte.einbahn;
        }
        s.attr = { ...s.attr, ...eigene };
        if ('gesperrt' in werte) { if (werte.gesperrt) s.attr.grund = p.hinweis; else delete s.attr.grund; }
        treffer++;
      }
      if (!treffer) throw new Error(`${wo}: trifft keinen Weg. Hat sich die OSM-Geometrie geändert?`);
    } else throw new Error(`${wo}: aktion muss "neu" oder "aendern" sein`);
  });
}

/** Zugeschnittene Wege -> Knoten (Kreuzungen, Wegenden) und Kanten mit voller Geometrie. */
export function baueGraph(wegeRoh, { korrekturen = { features: [] }, notausgaenge, hindernisse = [], hallen = [], eingang = EINGANG, ausgang = AUSGANG } = {}) {
  const wege = wegeRoh.map((w) => {
    const attr = attribute(w, { notausgaenge });
    return { ...w, teile: w.teile.map((s) => ({ ...s, attr: { ...attr, innen: attr.innen || hallen.some((h) => imRing(mitte(s.pa, s.pb), h)) } })) };
  });

  for (const platz of wege.filter((w) => w.flaeche)) {
    const zu = platz.teile.every((s, i) => !i || s.a === platz.teile[i - 1].b) && platz.teile.at(-1).b === platz.teile[0].a;
    const begehbare = wege.filter((w) => !w.flaeche && !w.quer && w.klasse !== 'gesperrt');
    begehbare.forEach((w) => verknuepfe(platz, w, `${platz.ref}/rand-${w.ref}`));
    if (!zu) continue; // an der Zoogrenze angeschnitten, der Umriss genügt
    const ring = [{ id: platz.teile[0].a, c: platz.teile[0].pa }, ...platz.teile.map((s) => ({ id: s.b, c: s.pb }))];
    const andere = new Set(wege.filter((w) => w !== platz && !w.quer).flatMap((w) => w.teile.flatMap((s) => [s.a, s.b])));
    const zugaenge = [...new Set(ring.map((r) => r.id))].filter((id) => andere.has(id));
    const pos = new Map(ring.map((r) => [r.id, r.c]));
    const quer = querverbindungen(ring, zugaenge, hindernisse).map(([a, b], i) => ({
      ref: `${platz.ref}/quer${i}`, tags: platz.tags, quer: true,
      teile: [{ a, b, pa: pos.get(a), pb: pos.get(b), m: haversine(pos.get(a), pos.get(b)), attr: { ...platz.teile[0].attr } }],
    }));
    // Wer mitten auf dem Platz steht, soll zwischen den Linien wechseln können.
    quer.forEach((q, i) => [...begehbare, ...quer.slice(0, i)].forEach((w, j) => verknuepfe(w, q, `${q.ref}x${j}`)));
    wege.push(...quer);
  }
  korrigiere(wege, korrekturen);

  // Knoten: Enden, Berührungen mehrerer Ways, Stellen mit Attributwechsel
  const an = new Map();
  const beruehre = (k, i, ende) => {
    if (!an.has(k)) an.set(k, { wege: new Set(), ende: false, zahl: 0 });
    const e = an.get(k); e.wege.add(i); e.zahl++; e.ende ||= ende;
  };
  wege.forEach((w, i) => w.teile.forEach((s, j) => {
    const vor = w.teile[j - 1], nach = w.teile[j + 1];
    const gleich = (x) => x && JSON.stringify(x.attr) === JSON.stringify(s.attr);
    beruehre(s.a, i, !(vor?.b === s.a && gleich(vor)));
    beruehre(s.b, i, !(nach?.a === s.b && gleich(nach)));
  }));
  const istKnoten = (k) => k === eingang || k === ausgang || an.get(k).ende || an.get(k).wege.size > 1 || an.get(k).zahl > 2;

  const kanten = [];
  for (const w of wege) {
    let lauf = null, n = 0;
    for (const s of w.teile) {
      if (!lauf) lauf = { von: s.a, geometrie: [s.pa], m: 0, attr: s.attr };
      lauf.geometrie.push(s.pb); lauf.m += s.m;
      if (!istKnoten(s.b)) continue;
      kanten.push({ id: `${w.ref}#${n++}`, von: String(lauf.von), nach: String(s.b), laenge: lauf.m, ...lauf.attr, geometrie: lauf.geometrie });
      lauf = null;
    }
  }

  // Nur was mit dem Eingang zusammenhängt; hinter Sperrungen liegende Wege gelten auch als gesperrt.
  const erreichbar = (ks) => {
    const g = new Map();
    for (const k of ks) for (const [x, y] of [[k.von, k.nach], [k.nach, k.von]]) g.set(x, [...(g.get(x) ?? []), y]);
    const da = new Set([String(eingang)]), stapel = [String(eingang)];
    while (stapel.length) for (const y of g.get(stapel.pop()) ?? []) if (!da.has(y)) { da.add(y); stapel.push(y); }
    return da;
  };
  const offen = erreichbar(kanten.filter((k) => !k.gesperrt));
  const verworfen = [], behalten = [];
  // Betriebswege (laut OSM gesperrt) bleiben ganz draußen, die übrigen Sperrungen bleiben als Kante sichtbar.
  const ohneBetrieb = kanten.filter((k) => k.grund !== 'laut OSM nicht für Besucher');
  const verbunden = erreichbar(ohneBetrieb);
  for (const k of ohneBetrieb) {
    if (!verbunden.has(k.von)) { verworfen.push(k); continue; }
    if (!k.gesperrt && !offen.has(k.von)) { k.gesperrt = true; k.grund = 'nur über gesperrte Wege erreichbar'; }
    behalten.push(k);
  }
  const rund = (x) => +x.toFixed(7);
  const knoten = {};
  for (const k of behalten) {
    k.geometrie = k.geometrie.map((p) => p.map(rund));
    k.laenge = +k.geometrie.reduce((x, p, i) => (i ? x + haversine(k.geometrie[i - 1], p) : 0), 0).toFixed(2);
    knoten[k.von] = k.geometrie[0];
    knoten[k.nach] = k.geometrie.at(-1);
  }
  return { knoten, kanten: behalten, verworfen };
}

/** Knoten, die von start aus begehbar sind (Einbahn beachtet). rueckwaerts: von wo aus man start erreicht. */
export function begehbar(graph, start, { rueckwaerts = false } = {}) {
  const g = new Map(), dazu = (a, b) => g.set(a, [...(g.get(a) ?? []), b]);
  for (const k of graph.kanten) {
    if (k.gesperrt) continue;
    const r = rueckwaerts ? -k.einbahn : k.einbahn;
    if (r !== -1) dazu(k.von, k.nach);
    if (r !== 1) dazu(k.nach, k.von);
  }
  const da = new Set([String(start)]), stapel = [String(start)];
  while (stapel.length) for (const y of g.get(stapel.pop()) ?? []) if (!da.has(y)) { da.add(y); stapel.push(y); }
  return da;
}

/** Nächste offene Kante zu einem Punkt. */
export function naechsteKante(graph, p, filter = () => true) {
  let b = { abstand: Infinity };
  for (const k of graph.kanten) {
    if (k.gesperrt || !filter(k)) continue;
    for (let i = 1; i < k.geometrie.length; i++) {
      const pr = projiziere(p, k.geometrie[i - 1], k.geometrie[i]);
      if (pr.abstand < b.abstand) b = { ...pr, kante: k, stueck: i - 1 };
    }
  }
  return b;
}
