import { haversine, projiziere, type Punkt } from './geo.ts';
import { aufPlatz, sichtfrei, type Platz } from './platz.ts';

export interface Kante {
  id: string;
  von: string;
  nach: string;
  laenge: number;
  treppe: boolean;
  innen: boolean;
  /** 0 = beide Richtungen, 1 = nur von → nach, -1 = nur nach → von */
  einbahn: number;
  gesperrt: boolean;
  saisonal: boolean;
  /** Fehlt er, gilt der Weg als fest. */
  belag?: 'fest' | 'kies' | 'rau' | 'ungeeignet' | 'unbekannt';
  geometrie: Punkt[];
  /** Nummer des Platzes, auf dem die Kante liegt. */
  platz?: number;
}
export interface Graph { knoten: Record<string, Punkt>; kanten: Kante[]; plaetze?: Platz[] }

/** Lage auf einer Kante: `m` Meter ab `von`, `abstand` Meter neben dem Weg.
 * platz: Dort geht es außerdem geradeaus zu jeder sichtbaren Ecke. Mitten darauf (drin) spielt die Kante keine Rolle. */
export interface Lage { kante: Kante; m: number; punkt: Punkt; abstand: number; platz?: { platz: Platz; strahlen: Kante[]; drin: boolean } }
export interface Route { meter: number; geometrie: Punkt[]; treppen: number; rau: number; unbekannt: number; start: number; ziel: number }
/** rollen: für Rollstuhl und Kinderwagen. Keine Treppen und Hängebrücken, unebene Wege nur, wenn es kaum anders geht. */
export interface Optionen { rollen?: boolean }

export const benutzbar = (k: Kante, o: Optionen = {}) => !k.gesperrt && !(o.rollen && (k.treppe || k.belag === 'ungeeignet'));
/** Umwegfaktor: 100 m rauer Weg zählen im Modus „rollen“ wie 400 m fester. */
const AUFSCHLAG: Record<string, number> = { kies: 1.3, unbekannt: 1.3, rau: 4 };
const faktor = (k: Kante, o: Optionen) => (o.rollen && AUFSCHLAG[k.belag ?? ''] || 1);

/**
 * Lotet einen Punkt auf die nächste benutzbare Kante.
 * innenAufschlag: Meter, die Innenwege schlechter gewertet werden. GPS kann Tunnel und
 * Wege darüber nicht unterscheiden, im Zweifel gilt dann der Weg im Freien.
 */
export function aufKante(graph: Graph, p: Punkt, o: Optionen & { max: number; innenAufschlag?: number }): Lage | null {
  let beste: Lage | null = null, wert = Infinity;
  for (const kante of graph.kanten) {
    if (!benutzbar(kante, o)) continue;
    let bis = 0;
    for (let i = 1; i < kante.geometrie.length; i++) {
      const [a, b] = [kante.geometrie[i - 1], kante.geometrie[i]];
      const stueck = haversine(a, b), pr = projiziere(p, a, b);
      const w = pr.abstand + (kante.innen ? (o.innenAufschlag ?? 0) : 0);
      if (pr.abstand <= o.max && w < wert) {
        wert = w;
        beste = { kante, m: Math.min(bis + pr.t * stueck, kante.laenge), punkt: pr.punkt, abstand: pr.abstand };
      }
      bis += stueck;
    }
  }
  const platz = beste?.kante.platz === undefined ? undefined : graph.plaetze?.[beste.kante.platz];
  if (!beste || !platz) return beste;
  const drin = aufPlatz(p, platz), ort = drin ? p : beste.punkt, { kante } = beste;
  const strahlen = platz.knoten.filter((k) => sichtfrei(ort, graph.knoten[k], platz)).map((k) => gerade(kante, ort, graph.knoten[k], k));
  if (!strahlen.length) return beste;
  return { ...beste, ...(drin ? { punkt: p, abstand: 0 } : {}), platz: { platz, strahlen, drin } };
}

/** Gerade Strecke über einen Platz, mit dem Belag der Kante daneben. */
const gerade = (k: Kante, a: Punkt, b: Punkt, nach = ''): Kante => ({ ...k, id: 'platz', von: '', nach, laenge: haversine(a, b), einbahn: 0, treppe: false, geometrie: [a, b] });
/** Direkt von Lage zu Lage auf demselben Platz. */
const direkt = (s: Lage, z: Lage): Kante | null =>
  s.platz && z.platz && s.platz.platz === z.platz.platz && sichtfrei(s.punkt, z.punkt, s.platz.platz) ? gerade(s.kante, s.punkt, z.punkt) : null;

/** Geometrie einer Kante zwischen zwei Lagen, bei bis < ab in Gegenrichtung. */
function ausschnitt(k: Kante, ab: number, bis: number): Punkt[] {
  if (bis < ab) return ausschnitt(k, bis, ab).reverse();
  const punkte: Punkt[] = [];
  let weg = 0;
  for (let i = 1; i < k.geometrie.length; i++) {
    const [a, b] = [k.geometrie[i - 1], k.geometrie[i]];
    const m = haversine(a, b);
    const auf = (x: number): Punkt => { const t = m ? (x - weg) / m : 0; return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]; };
    const letztes = i === k.geometrie.length - 1;
    if (!punkte.length && ab <= weg + m + (letztes ? 1 : 0)) punkte.push(auf(Math.min(ab, weg + m)));
    if (punkte.length) {
      if (bis <= weg + m || letztes) { punkte.push(auf(Math.min(bis, weg + m))); break; }
      punkte.push(b);
    }
    weg += m;
  }
  return punkte;
}

class Halde {
  private h: [number, string][] = [];
  get leer() { return this.h.length === 0; }
  rein(e: [number, string]) {
    const h = this.h;
    let i = h.push(e) - 1;
    while (i > 0) {
      const v = (i - 1) >> 1;
      if (h[v][0] <= h[i][0]) break;
      [h[v], h[i]] = [h[i], h[v]];
      i = v;
    }
  }
  raus(): [number, string] {
    const h = this.h, oben = h[0], ende = h.pop()!;
    if (h.length) {
      h[0] = ende;
      for (let i = 0; ;) {
        let k = i;
        for (const c of [2 * i + 1, 2 * i + 2]) if (c < h.length && h[c][0] < h[k][0]) k = c;
        if (k === i) break;
        [h[k], h[i]] = [h[i], h[k]];
        i = k;
      }
    }
    return oben;
  }
}

/**
 * Kürzeste Route zwischen beliebigen Start- und Ziellagen (Dijkstra mit mehreren Quellen
 * und Senken). Die Lagen teilen ihre Kante rechnerisch, der Graph bleibt unverändert.
 * Der Abstand neben dem Weg zählt mit, damit nicht ein entfernter Sichtpunkt gewinnt.
 */
export function finde(graph: Graph, starts: Lage[], ziele: Lage[], o: Optionen = {}): Route | null {
  const vor = (k: Kante) => k.einbahn !== -1, zurueck = (k: Kante) => k.einbahn !== 1;
  const nachbarn = new Map<string, { kante: Kante; nach: string }[]>();
  const dazu = (a: string, kante: Kante, nach: string) => {
    const l = nachbarn.get(a);
    if (l) l.push({ kante, nach }); else nachbarn.set(a, [{ kante, nach }]);
  };
  for (const k of graph.kanten) if (benutzbar(k, o)) {
    if (vor(k)) dazu(k.von, k, k.nach);
    if (zurueck(k)) dazu(k.nach, k, k.von);
  }

  type Schritt = { kante: Kante; ab: number; bis: number; vorher: string | null; start: number };
  const dist = new Map<string, number>(), her = new Map<string, Schritt>();
  const offen = new Halde();
  const besser = (n: string, d: number, s: Schritt) => {
    if (d < (dist.get(n) ?? Infinity)) { dist.set(n, d); her.set(n, s); offen.rein([d, n]); }
  };
  let best: { d: number; letzter: Schritt; ziel: number } | null = null;
  const fertig = (d: number, letzter: Schritt, ziel: number) => { if (!best || d < best.d) best = { d, letzter, ziel }; };

  starts.forEach((s, i) => {
    if (!benutzbar(s.kante, o)) return;
    const k = s.kante, f = faktor(k, o);
    if (!s.platz?.drin) {
      if (vor(k)) besser(k.nach, s.abstand + (k.laenge - s.m) * f, { kante: k, ab: s.m, bis: k.laenge, vorher: null, start: i });
      if (zurueck(k)) besser(k.von, s.abstand + s.m * f, { kante: k, ab: s.m, bis: 0, vorher: null, start: i });
    }
    for (const g of s.platz?.strahlen ?? []) besser(g.nach, s.abstand + g.laenge * f, { kante: g, ab: 0, bis: g.laenge, vorher: null, start: i });
    // Start und Ziel auf derselben Kante: direkt, sofern die Richtung erlaubt ist.
    ziele.forEach((z, j) => {
      const g = benutzbar(z.kante, o) ? direkt(s, z) : null;
      if (g) fertig(s.abstand + g.laenge * f + z.abstand, { kante: g, ab: 0, bis: g.laenge, vorher: null, start: i }, j);
      if (s.platz?.drin || z.platz?.drin) return;
      if (z.kante !== k || !(z.m >= s.m ? vor(k) || z.m === s.m : zurueck(k))) return;
      fertig(s.abstand + Math.abs(z.m - s.m) * f + z.abstand, { kante: k, ab: s.m, bis: z.m, vorher: null, start: i }, j);
    });
  });

  const enden = new Map<string, { z: Lage; j: number; ab: number; bis: number; kante: Kante }[]>();
  ziele.forEach((z, j) => {
    if (!benutzbar(z.kante, o)) return;
    const merke = (n: string, ab: number, bis = z.m, kante = z.kante) => enden.set(n, [...(enden.get(n) ?? []), { z, j, ab, bis, kante }]);
    for (const g of z.platz?.strahlen ?? []) merke(g.nach, g.laenge, 0, g);
    if (z.platz?.drin) return;
    if (vor(z.kante)) merke(z.kante.von, 0);
    if (zurueck(z.kante)) merke(z.kante.nach, z.kante.laenge);
  });

  while (!offen.leer) {
    const [d, n] = offen.raus();
    if (d > dist.get(n)!) continue;
    if (best && d >= (best as { d: number }).d) break;
    const start = her.get(n)!.start;
    for (const { z, j, ab, bis, kante } of enden.get(n) ?? []) {
      fertig(d + Math.abs(bis - ab) * faktor(kante, o) + z.abstand, { kante, ab, bis, vorher: n, start }, j);
    }
    for (const { kante, nach } of nachbarn.get(n) ?? []) {
      const hin = nach === kante.nach && n === kante.von;
      besser(nach, d + kante.laenge * faktor(kante, o), { kante, ab: hin ? 0 : kante.laenge, bis: hin ? kante.laenge : 0, vorher: n, start });
    }
  }
  if (!best) return null;

  const { letzter, ziel } = best as { d: number; letzter: Schritt; ziel: number };
  const schritte: Schritt[] = [];
  for (let s: Schritt | undefined = letzter; s; s = s.vorher === null ? undefined : her.get(s.vorher)) schritte.unshift(s);
  const geometrie: Punkt[] = [];
  for (const s of schritte) for (const p of ausschnitt(s.kante, s.ab, s.bis)) {
    const l = geometrie.at(-1);
    if (!l || haversine(l, p) > 0.01) geometrie.push(p);
  }
  const treppen = schritte.filter((s) => s.kante.treppe && Math.abs(s.bis - s.ab) > 0.1).length;
  const meter = (f: (k: Kante) => boolean) => schritte.reduce((x, s) => (f(s.kante) ? x + Math.abs(s.bis - s.ab) : x), 0);
  return {
    meter: meter(() => true) + starts[letzter.start].abstand + ziele[ziel].abstand, geometrie, treppen,
    rau: meter((k) => k.belag === 'rau'), unbekannt: meter((k) => k.belag === 'unbekannt'), start: letzter.start, ziel,
  };
}

/** wert: Länge samt Umwegfaktor, danach wird gewählt. meter: tatsächliche Länge. */
export interface Abstand { wert: number; meter: number }
/** Wege von einer Lage zu beliebig vielen anderen mit einem einzigen Suchlauf. Gleiches Maß wie finde(). */
export function wegeAb(graph: Graph, s: Lage, o: Optionen = {}): (z: Lage) => Abstand | null {
  const vor = (k: Kante) => k.einbahn !== -1, zurueck = (k: Kante) => k.einbahn !== 1;
  const nachbarn = new Map<string, [Kante, string][]>(), dist = new Map<string, Abstand>(), offen = new Halde();
  const dazu = (a: string, k: Kante, b: string) => { const l = nachbarn.get(a); if (l) l.push([k, b]); else nachbarn.set(a, [[k, b]]); };
  for (const k of graph.kanten) if (benutzbar(k, o)) {
    if (vor(k)) dazu(k.von, k, k.nach);
    if (zurueck(k)) dazu(k.nach, k, k.von);
  }
  const besser = (n: string, von: Abstand, k: Kante, m: number) => {
    const wert = von.wert + m * faktor(k, o);
    if (wert < (dist.get(n)?.wert ?? Infinity)) { dist.set(n, { wert, meter: von.meter + m }); offen.rein([wert, n]); }
  };
  const null_ = { wert: s.abstand, meter: s.abstand }, geht = benutzbar(s.kante, o);
  const drin = !!s.platz?.drin;
  if (geht) for (const g of s.platz?.strahlen ?? []) besser(g.nach, null_, g, g.laenge);
  if (geht && !drin && vor(s.kante)) besser(s.kante.nach, null_, s.kante, s.kante.laenge - s.m);
  if (geht && !drin && zurueck(s.kante)) besser(s.kante.von, null_, s.kante, s.m);
  while (!offen.leer) {
    const [d, n] = offen.raus(), da = dist.get(n)!;
    if (d <= da.wert) for (const [k, b] of nachbarn.get(n) ?? []) besser(b, da, k, k.laenge);
  }
  return (z) => {
    const k = z.kante, f = faktor(k, o);
    if (!geht || !benutzbar(k, o)) return null;
    let best: Abstand | null = null;
    const nimm = (von: Abstand | undefined, m: number) => {
      const wert = von ? von.wert + m * f + z.abstand : Infinity;
      if (von && wert < (best?.wert ?? Infinity)) best = { wert, meter: von.meter + m + z.abstand };
    };
    for (const g of z.platz?.strahlen ?? []) nimm(dist.get(g.nach), g.laenge);
    const g = direkt(s, z);
    if (g) nimm(null_, g.laenge);
    if (z.platz?.drin) return best;
    if (vor(k)) nimm(dist.get(k.von), z.m);
    if (zurueck(k)) nimm(dist.get(k.nach), k.laenge - z.m);
    if (k === s.kante && !drin && (z.m === s.m || (z.m > s.m ? vor(k) : zurueck(k)))) nimm(null_, Math.abs(z.m - s.m));
    return best;
  };
}

export const gehminuten = (meter: number, kmh: number) => Math.max(1, Math.ceil(meter / (kmh * 1000 / 60)));
