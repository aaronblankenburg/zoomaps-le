/** Dialog mit wechselndem Inhalt: Tagesplan, In der Nähe, Meine Tour, Weg als Text. */
import termineJson from '../data/termine.json';
import { NAECHSTE_WC, orte, type Ort } from './daten.ts';
import { GEHTEMPO_KMH, TOUR_MAX_ZIELE } from './konfig.ts';
import { gehminuten, type Route } from './lib/route.ts';
import { lies, merke } from './lib/speicher.ts';
import { istAlt, minuten, tagesplan, zooMinuten, type Termin } from './lib/termine.ts';
import { ordne } from './lib/tour.ts';
import { zeitlage, type Oeffnungszeiten } from './lib/oeffnung.ts';
import oeffnungJson from '../data/oeffnungszeiten.json';
import { beschreibe } from './lib/wegtext.ts';
import type { Schild } from './karte.ts';
import { BILDER } from './bilder.ts';
import { t } from './sprache.ts';
import { WELTEN, ZEICHEN } from './welten.ts';

export interface Umfeld {
  /** Weg vom gewählten Start, null ohne Start oder ohne Weg. */
  vomStart(ziel: Ort): Route | null;
  zwischen(von: Ort, ziel: Ort): Route | null;
  startName(): string | null;
  /** Wählt GPS als Start, wenn noch keiner da ist. */
  brauchtStart(): void;
  waehleZiel(o: Ort): void;
  startetBei(o: Ort): void;
  /** Nächster Abschnitt der Tour: ab dem Standort, ohne GPS genau ab dem letzten Endpunkt. */
  startetHier(): void;
  /** Hebt das Ziel auf und zeigt die ganze geplante Tour. */
  zeigePlan(): void;
  aktualisiere(): void;
}
let u: Umfeld;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const dialog = $<HTMLDialogElement>('liste');
const nachId = new Map(orte.map((o) => [o.id, o]));

function el(art: string, klasse = '', ...inhalt: (string | Node)[]) {
  const e = document.createElement(art);
  if (klasse) e.className = klasse;
  e.append(...inhalt);
  return e;
}
const absatz = (text: string) => el('p', 'hinweis', text);
const minutenText = (r: Route | null) => (r ? t('{0} Min. Weg', gehminuten(r.meter, GEHTEMPO_KMH)) : '');

/** Rundes Abzeichen mit Bild oder Emoji, sonst ein Punkt in der Farbe des Bereichs. */
export function abzeichen(o: Ort) {
  const z = el('i', 'abzeichen');
  z.setAttribute('aria-hidden', 'true');
  z.dataset.zeichen = o.zeichen ?? ZEICHEN[o.id] ?? '';
  if (BILDER[o.id]) { z.dataset.bild = ''; z.style.setProperty('--bild', `url("${BILDER[o.id]}")`); }
  z.style.setProperty('--welt', WELTEN[o.bereich].satt);
  return z;
}

function zeile(o: Ort, name: string, zusatz: string, beiKlick: () => void, zeit = '') {
  const b = el('button', 'zeile') as HTMLButtonElement;
  b.type = 'button';
  b.append(zeit ? el('b', '', zeit) : abzeichen(o));
  b.append(el('span', '', name, el('small', '', zusatz)));
  b.onclick = beiKlick;
  return el('li', '', b);
}
const abschnitt = (titel: string, zeilen: Node[]) => (zeilen.length ? [el('h3', '', titel), el('ul', '', ...zeilen)] : []);

let offen: (() => (Node | string)[]) | null = null;
function zeige(titel: string, inhalt: () => (Node | string)[]) {
  offen = inhalt;
  $('liste-titel').textContent = titel;
  $('liste-inhalt').replaceChildren(...inhalt());
  $('liste-inhalt').scrollTop = 0;
  if (!dialog.open) dialog.showModal();
}
/** Neue Position oder Minute: offene Liste auffrischen, ohne den Fokus zu verlieren. */
export function frischeAuf() {
  if (!dialog.open || !offen) return;
  const k = $('liste-inhalt'), neu = el('div', '', ...offen());
  if (neu.innerHTML === k.innerHTML) return;
  const knoepfe = () => [...k.querySelectorAll<HTMLElement>('button, input')];
  const nr = knoepfe().indexOf(document.activeElement as HTMLElement), hoch = k.scrollTop;
  k.replaceChildren(...neu.childNodes);
  k.scrollTop = hoch;
  if (nr >= 0) knoepfe()[nr]?.focus();
}
const geheZu = (o: Ort) => { dialog.close(); u.waehleZiel(o); };

// ---------- Termine ----------
const termine = termineJson.termine as Termin[];
const jetzt = () => new Date(Date.now());
const artText = (x: Termin) => x.art.map((a) => t(a === 'F' ? 'Fütterung' : 'Kommentierung')).join(' + ');
/** Ein Wort für die Zeile über der Karte, damit klar ist, worum es geht. */
const artKurz = (l: Termin[]) => (l.every((x) => x.art.includes('F')) ? t('Fütterung') : l.some((x) => x.art.includes('F')) ? t('Termine') : t('Kommentierung'));
const namen = (l: Termin[]) => l.map((x) => t(x.name)).join(', ');
const inMin = (x: Termin) => minuten(x.zeit) - zooMinuten(jetzt());
const dauer = (m: number) => (m < 60 ? t('in {0} Min.', m) : t('in {0} Std. {1} Min.', Math.floor(m / 60), m % 60));

function heute(): (Node | string)[] {
  const p = tagesplan(termine, zooMinuten(jetzt()));
  const eine = (x: Termin, vorbei = false) => {
    const o = nachId.get(x.ziel)!, m = inMin(x), r = vorbei ? null : u.vomStart(o);
    const weg = r && m > 0 && gehminuten(r.meter, GEHTEMPO_KMH) > m ? t('{0} Min. Weg, das wird zu knapp', gehminuten(r.meter, GEHTEMPO_KMH)) : minutenText(r);
    const li = zeile(o, t(x.name), [artText(x), t(x.wo), !vorbei && m > 0 ? dauer(m) : '', weg].filter(Boolean).join(' · '), () => geheZu(o), x.zeit);
    if (vorbei) li.className = 'vorbei';
    return li;
  };
  const link = el('a', '', t('Zeiten auf der Seite des Zoos')) as HTMLAnchorElement;
  link.href = termineJson.quelle; link.target = '_blank'; link.rel = 'noopener';
  return [
    ...(p.laufend.length + p.naechste.length ? [] : [el('p', '', t('Für heute sind alle Termine vorbei.'))]),
    ...abschnitt(t('Gerade begonnen'), p.laufend.map((x) => eine(x))), ...abschnitt(t('Als Nächstes'), p.naechste.map((x) => eine(x))),
    ...abschnitt(t('Später'), p.spaeter.map((x) => eine(x))), ...abschnitt(t('Vorbei'), p.vorbei.map((x) => eine(x, true))),
    absatz(t('Zeiten vom {0}. Der Zoo kann sie ändern, tagesaktuell stehen sie an den Info-Punkten. Wie lange ein Termin dauert, gibt der Zoo nicht an.', termineJson.stand.split('-').reverse().join('.'))),
    ...(istAlt(termineJson.stand, jetzt()) ? [el('p', 'achtung', t('Diese Zeiten sind älter als drei Monate und können überholt sein.'))] : []),
    el('p', 'hinweis', link),
  ];
}
export const zeigeHeute = () => zeige(t('Fütterungen & Kommentierungen'), heute);

/** Kurzfassung für die Karte: zwei Zeilen, dazu Schilder an den Orten. */
export function terminLage(): { oben: string; unten: string; schilder: Schild[] } {
  const p = tagesplan(termine, zooMinuten(jetzt()));
  const n = p.naechste[0];
  const texte = p.laufend.length ? [t('{0} jetzt: {1}', artKurz(p.laufend), namen(p.laufend)), n ? `${n.zeit} ${namen(p.naechste)}` : t('Danach heute nichts mehr')]
    : n ? [`${artKurz(p.naechste)} ${dauer(inMin(n))}`, `${n.zeit} ${namen(p.naechste)}`] : [t('Fütterungen & Kommentierungen'), t('Für heute vorbei, alle Zeiten ansehen')];
  const schilder = new Map<string, Schild>();
  const dazu = (x: Termin, klasse: string) => {
    if (schilder.has(x.ziel)) return;
    const o = nachId.get(x.ziel)!, zeit = klasse === 'laeuft' ? t('Jetzt') : x.zeit;
    schilder.set(x.ziel, { ort: x.ziel, klasse, zeichen: ZEICHEN[x.tier ?? x.ziel], bild: BILDER[x.tier ?? x.ziel], text: zeit, zusatz: t(x.name), ansage: `${zeit}, ${t(x.name)}, ${artText(x)}, ${t(x.wo)}`, klick: () => u.waehleZiel(o) });
  };
  for (const x of p.laufend) dazu(x, 'laeuft');
  for (const x of p.naechste) dazu(x, 'naechste');
  for (const x of p.spaeter) if (inMin(x) <= 60) dazu(x, 'spaeter');
  return { oben: texte[0], unten: texte[1], schilder: [...schilder.values()] };
}
/** Was am gewählten Ziel heute noch stattfindet. */
export function termineBei(o: Ort): string {
  const l = termine.filter((x) => x.ziel === o.id && inMin(x) > 0);
  return l.length ? t('Heute hier: {0}.', l.map((x) => `${x.zeit} ${artText(x)}`).join(', ')) : '';
}

// ---------- In der Nähe ----------
function naehe(): Node[] {
  const start = u.startName();
  if (!start) return [el('p', '', t('Dein Standort wird gesucht. Du kannst den Start auch von Hand wählen, dann siehst du hier, was dort in der Nähe ist.'))];
  const mit = orte.filter((o) => o.id !== NAECHSTE_WC && o.punkte.length).map((o) => ({ o, r: u.vomStart(o) })).filter((x): x is { o: Ort; r: Route } => !!x.r)
    .sort((a, b) => a.r.meter - b.r.meter);
  const zeilen = (l: typeof mit) => l.map(({ o, r }) => zeile(o, o.name, minutenText(r), () => geheZu(o)));
  const gruppe = (titel: string, passt: (o: Ort) => boolean, zahl: number) => abschnitt(titel, zeilen(mit.filter((x) => passt(x.o)).slice(0, zahl)));
  return [
    absatz(t('Gehzeit ab {0}', start)),
    ...gruppe(t('Tiere'), (o) => !o.art && o.bereich !== 'Eingang und Ausgang', 6),
    ...gruppe(t('Toiletten (WC)'), (o) => o.art === 'wc', 2),
    ...gruppe(t('Essen und Trinken'), (o) => o.art === 'essen', 3),
    ...gruppe(t('Spielplätze'), (o) => o.art === 'spielplatz', 2),
    ...gruppe(t('Aufzüge'), (o) => o.art === 'aufzug', 2),
  ];
}
export function zeigeNaehe() {
  if (!u.startName()) u.brauchtStart();
  zeige(t('In der Nähe'), naehe);
}

// ---------- Meine Tour ----------
const gemerkt = new Set((lies().merkliste ?? []).filter((id) => nachId.get(id)?.punkte.length));
/** vorschau: geplant, aber noch nicht losgegangen. */
let tour: { halte: Ort[][]; nr: number; vorschau: boolean } | null = null;
// Handys verwerfen Seiten im Hintergrund. Die Tour soll das überstehen.
const alt = lies().tour;
if (alt?.halte?.[alt.nr] && alt.halte.every((h) => h.length && h.every((id) => nachId.get(id)?.punkte.length))) tour = { nr: alt.nr, vorschau: !!alt.vorschau, halte: alt.halte.map((h) => h.map((id) => nachId.get(id)!)) };
const sichere = () => merke({ tour: tour ? { nr: tour.nr, halte: tour.halte.map((h) => h.map((o) => o.id)), ...(tour.vorschau ? { vorschau: true } : {}) } : undefined });

/** Orte mit denselben Sichtpunkten, etwa zwei Tiere in einem Gehege, sind ein einziger Halt. */
function halte(): Ort[][] {
  const nachPunkt = new Map<string, Ort[]>();
  for (const id of gemerkt) { const o = nachId.get(id)!, k = JSON.stringify(o.punkte); nachPunkt.set(k, [...(nachPunkt.get(k) ?? []), o]); }
  return [...nachPunkt.values()];
}
/** Beste Reihenfolge ab dem jetzigen Start. */
function reihe(h: Ort[][]): Ort[][] {
  const m = (r: Route | null) => r?.meter ?? Infinity;
  return ordne(h.map(([o]) => m(u.vomStart(o))), h.map(([a]) => h.map(([b]) => (a === b ? 0 : m(u.zwischen(a, b)))))).map((i) => h[i]);
}
function plane() {
  const start = u.startName() ? null : nachId.get('haupteingang')!;
  if (start) u.startetBei(start);
  tour = { halte: reihe(halte()), nr: 0, vorschau: true };
  sichere();
  dialog.close();
  u.zeigePlan();
}
/** Vor dem Losgehen: neuer Start, neue Reihenfolge. */
export function ordneNeu() {
  if (tour?.vorschau) { tour.halte = reihe(tour.halte); sichere(); }
}
/** Geplante Tour, solange sie noch nicht läuft. */
export const tourPlan = () => (tour?.vorschau ? {
  halte: tour.halte.map((h) => h[0]),
  los: () => { tour!.vorschau = false; sichere(); u.waehleZiel(tour!.halte[0][0]); },
  schliesse: () => { tour = null; sichere(); u.aktualisiere(); },
} : null);
/** Was nach dem jetzigen Halt noch kommt. */
export const tourRest = (): Ort[] => (tour && !tour.vorschau ? tour.halte.slice(tour.nr + 1).map((h) => h[0]) : []);

const oeffnung = oeffnungJson as Oeffnungszeiten;
export const dauerText = (min: number) => (min < 60 ? t('{0} Min.', min) : t('{0} Std. {1} Min.', Math.floor(min / 60), min % 60));
const uhr = (z: string) => z.replace(/^0|:00$/g, '');
/** Passt die Gehzeit samt Weg zum Ausgang noch in die Öffnungszeit? */
export function tourZeit(gehMin: number, zahl: number): { text: string; warnt: boolean; schaffbar: boolean; offen: boolean; zu: string } {
  const z = zeitlage(oeffnung, jetzt(), gehMin, zahl), fuenfer = (m: number) => Math.floor(m / 5) * 5;
  const wann = z.wann === 'offen' ? t('Der Zoo schließt heute um {0} Uhr.', uhr(z.zu))
    : z.wann === 'heute' ? t('Der Zoo hat heute von {0} bis {1} Uhr geöffnet.', uhr(z.auf), uhr(z.zu))
    : t('Der Zoo hat für heute geschlossen. Morgen ist von {0} bis {1} Uhr geöffnet.', uhr(z.auf), uhr(z.zu));
  const urteil = z.urteil === 'reicht' ? t('Zum Anschauen bleiben etwa {0}', dauerText(z.rest < 10 ? z.rest : fuenfer(z.rest)))
    : z.urteil === 'knapp' ? t('Das wird knapp: Zum Anschauen bleiben höchstens {0} Min. je Halt.', Math.floor(z.rest / zahl))
    : t('Das ist nicht zu schaffen: Selbst ohne Anschauen fehlen etwa {0}', dauerText(-z.rest));
  return { text: `${wann} ${urteil}`, warnt: z.urteil !== 'reicht', schaffbar: z.urteil !== 'zuviel', offen: z.wann === 'offen', zu: uhr(z.zu) };
}
const haltName = (h: Ort[]) => h.map((o) => o.name).join(', ');

function tourInhalt(): Node[] {
  const aus: Node[] = [];
  if (tour) {
    const l = tour.halte.map((h, i) => { const li = zeile(h[0], `${i + 1}. ${haltName(h)}`, i < tour!.nr ? t('gesehen') : i === tour!.nr && !tour!.vorschau ? t('nächstes Ziel') : '', () => { tour!.nr = i; tour!.vorschau = false; sichere(); geheZu(h[0]); }); if (i < tour!.nr) li.className = 'vorbei'; return li; });
    aus.push(...abschnitt(t('Deine Reihenfolge'), l));
  }
  const zahl = halte().length, los = el('button', 'haupt', t(tour ? 'Tour neu planen' : 'Tour planen'), zahl ? ` (${zahl})` : '') as HTMLButtonElement;
  los.type = 'button';
  los.disabled = !zahl || zahl > TOUR_MAX_ZIELE;
  los.onclick = plane;
  aus.push(absatz(t('Kreuze an, was du sehen möchtest. Die App sucht eine Reihenfolge mit wenig Laufweg, ab deinem Start oder ab dem Haupteingang.')));
  // Klebt am unteren Rand der Liste und ist so an jeder Stelle erreichbar.
  const leiste = el('div', 'fussleiste', ...(zahl > TOUR_MAX_ZIELE ? [el('p', 'achtung', t('Höchstens {0} Ziele auf einmal.', TOUR_MAX_ZIELE))] : []), los);
  if (gemerkt.size) {
    const leeren = el('button', 'neben', t('Auswahl löschen')) as HTMLButtonElement;
    leeren.type = 'button';
    leeren.onclick = () => { gemerkt.clear(); tour = null; sichere(); merke({ merkliste: [] }); frischeAuf(); u.aktualisiere(); };
    leiste.append(leeren);
  }
  for (const bereich of Object.keys(WELTEN)) {
    const l = orte.filter((o) => o.bereich === bereich && o.punkte.length && (!o.art || o.art === 'erlebnis') && bereich !== 'Eingang und Ausgang').map((o) => {
      const k = document.createElement('input');
      k.type = 'checkbox';
      k.toggleAttribute('checked', gemerkt.has(o.id));
      k.value = o.id;
      k.onchange = () => { if (k.checked) gemerkt.add(o.id); else gemerkt.delete(o.id); merke({ merkliste: [...gemerkt] }); frischeAuf(); };
      return el('li', '', el('label', 'zeile', k, abzeichen(o), el('span', '', o.name)));
    });
    aus.push(...abschnitt(t(bereich), l));
  }
  aus.push(leiste);
  return aus;
}
export const zeigeTour = () => zeige(t('Meine Tour'), tourInhalt);

/** Leiste im Bedienfeld während einer Tour. */
export function tourLeiste(ziel: Ort | null): { bild: Node; text: string; kurz: string; da: boolean; knopf: string; weiter: () => void } | null {
  if (!tour) return null;
  if (tour.vorschau) return ziel ? { bild: abzeichen(ziel), da: false, kurz: '', text: t('Deine Tour ist geplant.'), knopf: t('Zurück zur Tour'), weiter: () => u.zeigePlan() } : null;
  const { halte: h, nr } = tour, da = h[nr].some((o) => o.id === ziel?.id), letzter = nr === h.length - 1;
  return {
    bild: abzeichen(h[nr][0]),
    da, kurz: `${nr + 1}/${h.length} ${haltName(h[nr])}`,
    text: t('Ziel {0} von {1}: {2}', nr + 1, h.length, haltName(h[nr])),
    knopf: t(!da ? 'Zurück zur Tour' : letzter ? 'Tour beenden' : 'Gesehen, weiter'),
    weiter: () => {
      if (!da) { u.waehleZiel(h[nr][0]); return; }
      if (letzter) { tour = null; sichere(); u.aktualisiere(); return; }
      tour!.nr++;
      sichere();
      u.startetHier();
      u.waehleZiel(h[nr + 1][0]);
    },
  };
}
export const tourSchilder = (): Schild[] => (tour?.halte ?? []).map((h, i) => ({
  ort: h[0].id, klasse: i < tour!.nr ? 'halt gesehen' : 'halt', zeichen: h[0].zeichen ?? ZEICHEN[h[0].id], bild: BILDER[h[0].id], text: String(i + 1), ansage: t('Halt {0}: {1}', i + 1, haltName(h)),
  klick: () => { if (!tour!.vorschau) { tour!.nr = i; sichere(); } u.waehleZiel(h[0]); },
}));

// ---------- Weg als Text ----------
const HIMMEL = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
const DREHUNG = { links: 'Links abbiegen', rechts: 'Rechts abbiegen', halblinks: 'Halb links halten', halbrechts: 'Halb rechts halten', zurueck: 'Umkehren', los: '' };
export function zeigeWegtext(route: Route, ziel: Ort) {
  const marken = orte.filter((o) => o.id !== NAECHSTE_WC).flatMap((o) => o.punkte.map((p) => ({ name: o.name.replace(/ \(.*\)/, ''), punkt: p.punkt })));
  const schritte = beschreibe(route.geometrie, marken).map((s) => {
    const m = Math.max(5, Math.round(s.meter / 5) * 5);
    if (s.himmel !== undefined) return t('Gehe {0} m nach {1}.', m, t(HIMMEL[s.himmel]));
    const dreh = t(DREHUNG[s.richtung]);
    return s.bei ? t('{0} (bei {1}), dann {2} m.', dreh, s.bei, m) : t('{0}, dann {1} m.', dreh, m);
  });
  zeige(t('Weg als Text'), () => [
    absatz(t('Aus der Karte berechnet und noch nicht vor Ort geprüft.')),
    el('ol', 'schritte', ...[...schritte, t('Du bist am Ziel: {0}.', ziel.name)].map((s) => el('li', '', s))),
  ]);
}

export function starteListen(umfeld: Umfeld) {
  u = umfeld;
  $('liste-zu').addEventListener('click', () => dialog.close());
  $('jetzt').addEventListener('click', zeigeHeute);
  $('naehe-auf').addEventListener('click', zeigeNaehe);
  $('tour-auf').addEventListener('click', zeigeTour);
  $('plan-aendern').addEventListener('click', zeigeTour);
  $('zeiten-stand').textContent = oeffnung.stand.split('-').reverse().join('.');
  $('tour-kurz').addEventListener('click', zeigeTour);
}
