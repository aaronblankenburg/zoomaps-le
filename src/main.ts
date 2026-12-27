// Hier statt in karte.ts: schlüge das Nachladen fehl, käme die ganze Karte nicht.
import 'maplibre-gl/dist/maplibre-gl.css';
import './stil.css';
import { GEHTEMPO_KMH, GPS_MAX_ABSTAND_M, GPS_MAX_UNGENAU_M, MAX_ABSTAND_M } from './konfig.ts';
import { graph, halle, karte as daten, NAECHSTE_WC, orte, rollstuhlWc, stand, type Ort } from './daten.ts';
import { haversine, imRing, type Punkt } from './lib/geo.ts';
import { aufKante, benutzbar, finde, gehminuten, wegeAb, type Abstand, type Lage, type Route } from './lib/route.ts';
import { waehlePunkte, type Wege } from './lib/tour.ts';
import { HALT_MIN } from './lib/ablauf.ts';
import { abgelaufen, lies, merke, type Stand } from './lib/speicher.ts';
import { drehung, kartenneigung, rund } from './lib/blick.ts';
import { beobachteLage, erlaubeSensoren } from './ich.ts';
import { beurteile, type Position } from './lib/standort.ts';
import { suche } from './lib/suche.ts';
import { zooMinuten } from './lib/termine.ts';
import type { Kartenansicht, Schild } from './karte.ts';
import { BILDER } from './bilder.ts';
import { WELTEN, ZEICHEN } from './welten.ts';
import { abzeichen, beginn, frischeAuf, starteListen, terminLage, termineBei, dauerText, optionen as planOptionen, ordneNeu, planText, tourLeiste, tourPlan, tourRest, tourSchilder, tourZeit, tourZeiten, zeigeWegtext } from './listen.ts';
import { starteOffline } from './offline.ts';
import { englisch, t, uebersetzeSeite } from './sprache.ts';

uebersetzeSeite();
type Wahl = Ort | 'gps' | null;
type Seite = 'start' | 'ziel';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const zustand = { start: null as Wahl, ziel: null as Ort | null, rollen: !!lies().rollen };
let position: Position | null = null; // letzte brauchbare Position
let gpsMeldung = '';
let gpsUhr: number | null = null;
let genau = false; // letzte Meldung war brauchbar, position also aktuell
let vorlaeufig = false; // Start nur ersatzweise gesetzt, der nächste gute Standort löst ihn ab
let gefragt = false; // Standort über den Knopf auf der Karte angefordert
let weggetippt = ''; // Meldung, die schon geschlossen wurde
let zuletzt: Punkt | null = null; // auch ungenau, so wie auf der Karte zu sehen
let folge = false; // Karte bleibt auf dem Standort, bis jemand sie verschiebt
let karte: Kartenansicht | null = null;

// ---------- Route ----------
interface Kandidat { lage: Lage; ort: Punkt; geprueft: boolean }
const optionen = () => ({ rollen: zustand.rollen });

function lagen(w: Wahl): Kandidat[] {
  if (w === 'gps') {
    if (!position) return [];
    const lage = aufKante(graph, position.punkt, { ...optionen(), max: GPS_MAX_ABSTAND_M, innenAufschlag: imRing(position.punkt, halle) ? 0 : 10 });
    return lage ? [{ lage, ort: position.punkt, geprueft: true }] : [];
  }
  const punkte = w?.id === NAECHSTE_WC && zustand.rollen ? rollstuhlWc : w?.punkte ?? [];
  return punkte.flatMap((s) => {
    let lage = aufKante(graph, s.punkt, { max: MAX_ABSTAND_M });
    // Liegt der Sichtpunkt auf einer Treppe, zählt mit Rollstuhl nur ein stufenloser Weg direkt daneben.
    if (lage && !benutzbar(lage.kante, optionen())) lage = aufKante(graph, s.punkt, { ...optionen(), max: 5 });
    return lage ? [{ lage, ort: s.punkt, geprueft: s.geprueft }] : [];
  });
}

/** Suchläufe ab festen Sichtpunkten, der Graph ändert sich ja nicht. */
const abPunkt = new Map<string, ReturnType<typeof wegeAb>>();
/** Wege ab dem Start und zwischen allen Sichtpunkten der Orte. */
function netz(von: Wahl, ziele: Ort[]) {
  const je = ziele.map(lagen), alle = je.flat();
  let nr = 0;
  const punkte = je.map((l) => l.map(() => nr++));
  const zeile = (ab: ReturnType<typeof wegeAb>) => alle.map((k) => ab(k.lage));
  const start = lagen(von).map((k) => zeile(wegeAb(graph, k.lage, optionen())));
  const wege: Wege = [alle.map((_, i) => start.reduce<Abstand | null>((x, z) => (z[i] && (!x || z[i]!.wert < x.wert) ? z[i] : x), null))];
  for (const { lage, ort } of alle) {
    const k = `${zustand.rollen} ${ort}`;
    if (!abPunkt.has(k)) abPunkt.set(k, wegeAb(graph, lage, optionen()));
    wege.push(zeile(abPunkt.get(k)!));
  }
  return { punkte, wege, alle };
}
/** Legt je Halt den Sichtpunkt fest, mit dem die ganze restliche Strecke am kürzesten ist. */
function legeFest(von: Wahl, halte: Ort[], zeiten: number[][]): Ort[] {
  const { punkte, wege, alle } = netz(von, halte);
  const w = waehlePunkte(halte.map((o, i) => ({ punkte: punkte[i], zeiten: zeiten[i], dauer: o.id === 'ausgang' ? 0 : HALT_MIN })), wege, zeiten.some((z) => z.length) ? { ...beginn(), jeMin: GEHTEMPO_KMH * 1000 / 60 } : undefined);
  return halte.map((o, i) => { const p = w.punkte[i]; return p === null ? o : { ...o, punkte: [{ punkt: alle[p].ort, geprueft: alle[p].geprueft }] }; });
}
const wegZwischen = (a: Wahl, b: Ort) => finde(graph, lagen(a).map((k) => k.lage), lagen(b).map((k) => k.lage), optionen());
let letzte: { route: Route; ziel: Ort; beginn: Punkt; ende: Ort['punkte'][number] } | null = null;

/** Mehrere Halte hintereinander. Jeder Abschnitt beginnt dort, wo der vorige endet. */
function strecke(von: Wahl, halte: Ort[]) {
  const s = { meter: 0, treppen: false, geometrie: [] as Punkt[], zubringer: [] as [Punkt, Punkt][], beginn: null as Punkt | null, fehlt: [] as Ort[], beine: [] as number[] };
  for (const o of halte) {
    const a = lagen(von), b = lagen(o), r = finde(graph, a.map((k) => k.lage), b.map((k) => k.lage), optionen());
    s.beine.push(r?.meter ?? 0);
    if (!r) { s.fehlt.push(o); continue; }
    const enden = [a[r.start], b[r.ziel]];
    s.meter += r.meter;
    s.treppen ||= !!r.treppen;
    s.geometrie.push(...r.geometrie);
    s.zubringer.push(...enden.filter((k) => haversine(k.ort, k.lage.punkt) > 2).map((k): [Punkt, Punkt] => [k.ort, k.lage.punkt]));
    s.beginn ??= enden[0].ort;
    von = { ...o, punkte: [{ punkt: enden[1].ort, geprueft: enden[1].geprueft }] };
  }
  return { ...s, ende: von };
}
const ausgang = orte.find((o) => o.id === 'ausgang')!;
/** Die Berechnung ist bei 25 Halten nicht umsonst, GPS meldet sich aber jede Sekunde. */
function gemerkteStrecke() {
  let alt = '', wert: { tour: ReturnType<typeof strecke>; hinaus: ReturnType<typeof strecke> };
  return (von: Wahl, halte: Ort[]) => {
    const orteText = (o: Wahl) => (o === 'gps' ? position?.punkt.map((x) => x.toFixed(4)) : o?.punkte.map((p) => p.punkt));
    const neu = JSON.stringify([zustand.rollen, orteText(von), halte.map((o) => [o.id, orteText(o)])]);
    if (neu !== alt) { const tour = strecke(von, halte); wert = { tour, hinaus: strecke(tour.ende, [ausgang]) }; alt = neu; }
    return wert;
  };
}
const letztesZiel = (r: Route, nach: Kandidat[]): Ort => ({ ...zustand.ziel!, punkte: [{ punkt: nach[r.ziel].ort, geprueft: nach[r.ziel].geprueft }] });
const planStrecke = gemerkteStrecke(), restStrecke = gemerkteStrecke();

/** Vorschau der ganzen Tour: Strecke auf der Karte, Gehzeit, Länge und ob die Öffnungszeit reicht. */
function zeigePlan(plan: NonNullable<ReturnType<typeof tourPlan>>, einpassen: boolean) {
  // Nach dem Neuladen ist noch kein Start gewählt.
  if (!zustand.start) { zustand.start = orte.find((o) => o.id === 'haupteingang')!; vorlaeufig = true; $('start').querySelector('span')!.textContent = zustand.start.name; $('start').classList.remove('leer'); }
  const { start } = zustand, sucht = start === 'gps' && !position;
  const { tour, hinaus } = planStrecke(start, legeFest(start, plan.halte, plan.zeiten)), da = plan.halte.length - tour.fehlt.length - (plan.zumAusgang ? 1 : 0);
  planOptionen.zeige();
  $('plan-start').textContent = t('ab {0}', start === 'gps' ? t('Mein Standort') : start.name);
  $('plan-los').onclick = plan.los;
  $('plan-zu').onclick = plan.schliesse;
  const inhalt: HTMLElement[] = [];
  if (sucht) inhalt.push(absatz('kopf', t('Meine Tour')), absatz('hinweis', t('Standort wird gesucht …')));
  else {
    const min = gehminuten(tour.meter, GEHTEMPO_KMH), raus = gehminuten(hinaus.meter, GEHTEMPO_KMH);
    const km = tour.meter < 1000 ? meterText(tour.meter) : `${(tour.meter / 1000).toLocaleString(englisch ? 'en' : 'de', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
    inhalt.push(absatz('kopf', `${dauerText(min)} · ${km}`));
    inhalt.push(absatz('hinweis', [
      plan.zumAusgang ? t('Nur Gehzeit, bis zum Ausgang') : t('Nur Gehzeit, dazu {0} Min. zum Ausgang', raus), tour.treppen ? t('Treppen') : '',
    ].filter(Boolean).join(' · ')));
    if (tour.fehlt.length) inhalt.push(absatz('achtung', t('Kein Weg bekannt zu: {0}.', tour.fehlt.map((o) => o.name).join(', '))));
    plan.rechne(tour.beine.map((m) => m / (GEHTEMPO_KMH * 1000 / 60)));
    if (da && planOptionen.mitTerminen()) inhalt.push(...planText(raus).map((x) => absatz(x.warnt ? 'achtung' : 'hinweis', x.text)));
    else if (da) { const z = tourZeit(min + raus, da); inhalt.push(absatz(z.warnt ? 'achtung' : 'hinweis', z.text)); }
  }
  const aus = $('plan-text'), text = inhalt.map((e) => e.className + e.textContent).join('|');
  if (aus.dataset.text !== text) { aus.dataset.text = text; aus.replaceChildren(...inhalt); }
  karte?.zeige(tour.geometrie, start === 'gps' ? null : tour.beginn, null, tour.zubringer);
  if (einpassen && tour.geometrie.length) { setzeFolge(false); karte?.passeEin([...tour.geometrie, ...tour.zubringer.flat()]); }
}

function absatz(klasse: string, text: string) {
  const p = document.createElement('p');
  p.className = klasse;
  p.textContent = text;
  return p;
}
const meterText = (m: number) => `${m < 100 ? Math.round(m) : Math.round(m / 10) * 10} m`;

function aktualisiere(einpassen = true) {
  const { start, ziel } = zustand;
  for (const [seite, w, leer] of [['start', start, t('Tier oder Standort wählen')], ['ziel', ziel, t('Tier oder Ort wählen')]] as const) {
    const s = $(seite).querySelector('span')!;
    s.textContent = w === 'gps' ? t('Mein Standort') : w?.name ?? leer;
    $(seite).classList.toggle('leer', !w);
  }
  $<HTMLButtonElement>('tauschen').disabled = start === 'gps' || (!start && !ziel);

  const m = $('meldung');
  m.hidden = !(start === 'gps' || gefragt) || !gpsMeldung || gpsMeldung === weggetippt;
  if (m.firstElementChild!.textContent !== gpsMeldung) m.firstElementChild!.textContent = gpsMeldung;

  const aus = $('ergebnis');
  const tour = tourLeiste(ziel);
  // Auf einer Tour zählt der ganze Rest, nicht der nächste Sichtpunkt. Von jedem Standort aus neu gerechnet.
  const fest = tour?.da && start ? legeFest(start, [ziel!, ...tourRest()], tourZeiten()) : null;
  const von = lagen(start), nach = lagen(fest?.[0] ?? ziel);
  const inhalt: HTMLElement[] = [];
  const route = start && ziel ? finde(graph, von.map((k) => k.lage), nach.map((k) => k.lage), optionen()) : null;

  const plan = ziel ? null : tourPlan();
  $('plan').hidden = !plan;
  $('kompakt').hidden = !!plan;
  // Unterwegs nur warnen, wenn es selbst ohne Anschauen nicht mehr reicht.
  let zuSpaet = '';
  if (route && tour?.da) {
    const { tour: rest, hinaus } = restStrecke(letztesZiel(route, nach), fest!.slice(1));
    const z = tourZeit(gehminuten(route.meter + rest.meter + hinaus.meter, GEHTEMPO_KMH), tourRest().length + 1);
    if (z.offen && !z.schaffbar) zuSpaet = z.zu;
  }

  if (plan) zeigePlan(plan, einpassen);
  else if (route) {
    const [s, z] = [von[route.start], nach[route.ziel]];
    if (route.meter < 5) inhalt.push(absatz('gross', t('Du bist schon da')));
    else {
      const p = absatz('gross', t('{0} Min.', gehminuten(route.meter, GEHTEMPO_KMH)));
      const strecke = document.createElement('span');
      strecke.textContent = meterText(route.meter);
      p.append(' ', strecke);
      inhalt.push(p);
    }
    const hinweise = [
      zuSpaet ? t('Der ganze Rest der Tour ist bis {0} Uhr nicht mehr zu schaffen.', zuSpaet) : '',
      termineBei(ziel!), route.treppen ? t('Route führt über Treppen.') : '',
      zustand.rollen && route.rau >= 5 ? t('Davon etwa {0} m auf unebenem Belag.', Math.round(route.rau)) : '',
      zustand.rollen && route.unbekannt >= 10 ? t('Auf {0} m ist der Belag nicht bekannt.', Math.round(route.unbekannt)) : '',
      zustand.rollen ? t('Steigungen sind nicht erfasst.') : '',
      zustand.rollen && ziel!.art === 'wc' && ziel!.id !== NAECHSTE_WC && !ziel!.rollstuhl ? t('Im Zooplan nicht als rollstuhlgerecht gekennzeichnet.') : '',
      ziel!.hinweis, z.geprueft || ziel!.ungefaehr ? '' : t('Der Sichtpunkt ist geschätzt und noch nicht vor Ort geprüft.'),
    ].filter(Boolean);
    if (hinweise.length) inhalt.push(absatz('hinweis', hinweise.join(' ')));
    const zubringer = [s, z].filter((k) => haversine(k.ort, k.lage.punkt) > 2).map((k): [Punkt, Punkt] => [k.ort, k.lage.punkt]);
    karte?.zeige(route.geometrie, start === 'gps' ? null : s.ort, z.ort, zubringer);
    if (einpassen) { setzeFolge(false); karte?.passeEin([...route.geometrie, s.ort, z.ort]); }
    letzte = { route, ziel: ziel!, beginn: s.ort, ende: { punkt: z.ort, geprueft: z.geprueft } };
    if (route.meter >= 5) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'wegtext'; b.textContent = t('Weg als Text');
      b.onclick = () => { if (letzte) zeigeWegtext(letzte.route, letzte.ziel); };
      inhalt[0].append(' ', b);
    }
  } else {
    if (start && ziel && von.length + (start === 'gps' ? 0 : 1) > 0) {
      inhalt.push(absatz('gross', t('Keine Route gefunden')));
      inhalt.push(absatz('hinweis', t(zustand.rollen ? 'Für Rollstuhl und Kinderwagen ist kein Weg zu diesem Ziel bekannt.' : 'Zwischen diesen Punkten ist kein offener Weg bekannt.')));
    } else if (start === 'gps' && position && !von.length) {
      inhalt.push(absatz('hinweis', t('In deiner Nähe ist kein Weg bekannt. Bitte wähle den Start von Hand.')));
    }
    const p = start !== 'gps' && start?.punkte.length === 1 ? start.punkte[0].punkt : null;
    karte?.zeige(null, p, ziel?.punkte.length === 1 ? ziel.punkte[0].punkt : null);
  }
  // Nur bei Änderung ersetzen, sonst liest der Screenreader jede GPS-Meldung vor.
  const text = inhalt.map((e) => e.textContent).join('|');
  if (aus.dataset.text !== text) { aus.dataset.text = text; aus.replaceChildren(...inhalt); }

  $('tour').hidden = !tour;
  if (tour) { $('tour').firstElementChild!.replaceChildren(tour.bild, tour.text); $('tour-weiter').textContent = tour.knopf; $('tour-weiter').onclick = tour.weiter; }
  zeigeKompakt(route, tour, zuSpaet);
  karte?.zeigeSchilder('tour', tourSchilder());
  zeigeTerminSchilder();
  frischeAuf();
  if (ziel === null && !zuletzt && ich) beendeIch();
  $('perspektive').hidden = !ich && !route && !zuletzt;
  richteIch();
  merkeStand();
}

// ---------- Bedienfeld ----------
/** Am Handy ist nur eine Zeile zu sehen. Alles Weitere klappt über die Karte. */
function klappe(auf: boolean) {
  if (document.body.classList.contains('offen') === auf) return;
  const drin = $('voll').contains(document.activeElement);
  document.body.classList.toggle('offen', auf);
  for (const id of ['feld-auf', 'lage-auf']) $(id).setAttribute('aria-expanded', String(auf));
  if (auf) { klappeGruppen(false); $('voll').scrollTop = 0; $('feld-zu').focus(); }
  else if (drin) $($('lage').hidden ? 'feld-auf' : 'lage-auf').focus();
}
function klappeGruppen(auf: boolean) {
  $('gruppen').classList.toggle('auf', auf);
  $('gruppen-auf').setAttribute('aria-expanded', String(auf));
}
/** Die Zeile unter der Karte: Suche oder, mit Ziel, Gehzeit und nächster Schritt. */
function zeigeKompakt(route: Route | null, tour: ReturnType<typeof tourLeiste>, zuSpaet: string) {
  const { start, ziel, rollen } = zustand, belegt = !!ziel || !!tour;
  for (const id of ['wohin', 'tour-kurz', 'feld-auf']) $(id).hidden = belegt;
  $('lage').hidden = !belegt;
  $('weg').hidden = !ziel || !!tour?.da;
  const los = $('los');
  // Tour nach dem Neuladen, noch ohne Start: erst den Weg zum jetzigen Halt anbieten.
  const schritt = tour && (start || !tour.da) ? tour : null;
  los.hidden = !schritt && (!ziel || !!route || !!start);
  if (schritt) { los.textContent = schritt.knopf; los.onclick = schritt.weiter; }
  else { los.textContent = t('Route ab hier'); los.onclick = () => waehle('start', 'gps'); }
  if (!belegt) return;
  const gross = !ziel ? t('Meine Tour') : route ? (route.meter < 5 ? t('Du bist schon da') : `${t('{0} Min.', gehminuten(route.meter, GEHTEMPO_KMH))} · ${meterText(route.meter)}`)
    : start && (start !== 'gps' || position) ? t('Keine Route gefunden') : ziel.name;
  // Was unterwegs überrascht, steht auch hier. Alles andere im aufgeklappten Feld.
  const achtung = !route ? '' : zuSpaet ? t('Tour bis {0} Uhr nicht zu schaffen', zuSpaet) : route.treppen ? t('Treppen') : rollen && (route.rau >= 5 || route.unbekannt >= 10) ? t('Belag beachten')
    : rollen && ziel!.art === 'wc' && ziel!.id !== NAECHSTE_WC && !ziel!.rollstuhl ? t('nicht rollstuhlgerecht') : '';
  // Zu einem eingeplanten Termin kommt man noch hin, solange er nicht länger als eine Viertelstunde läuft.
  const um = zooMinuten(new Date(Date.now())) + (route ? gehminuten(route.meter, GEHTEMPO_KMH) : 0);
  const spaet = tour?.da && tour.termin !== null && um > tour.termin && um <= tour.termin + 15 ? t('Termin hat dann schon begonnen') : '';
  const name = tour && (tour.da || !ziel) ? tour.kurz : gross === ziel?.name ? t(start ? 'Standort wird gesucht …' : 'Start fehlt noch') : ziel!.name;
  const klein = [achtung, name, spaet].filter(Boolean).join(' · ');
  const knopf = $('lage-auf'), text = `${gross}|${klein}|${ziel?.id}`;
  if (knopf.dataset.text === text) return;
  knopf.dataset.text = text;
  const s = document.createElement('span'), b = document.createElement('b'), k = document.createElement('small');
  b.textContent = gross; k.textContent = klein;
  s.append(b, ' ', k);
  knopf.replaceChildren(ziel ? abzeichen(ziel) : tour!.bild.cloneNode(true), s);
}

let terminSchilder: Schild[] = [];
/** In der Vorschau einer Tour würden die Termine deren Strecke verdecken. */
const zeigeTerminSchilder = () => karte?.zeigeSchilder('termine', $('plan').hidden ? terminSchilder : []);
/** Kommentierungen und Fütterungen bezogen auf die jetzige Uhrzeit, auf der Karte und in der Zeile darüber. */
function zeigeTermine() {
  const { oben, unten, schilder } = terminLage(), [b, s] = $('jetzt').children;
  b.textContent = oben; s.textContent = unten;
  terminSchilder = schilder;
  zeigeTerminSchilder();
  frischeAuf();
}

// ---------- Standort ----------
function stoppeGps() {
  if (gpsUhr !== null) navigator.geolocation.clearWatch(gpsUhr);
  gpsUhr = null; position = null; genau = false; zuletzt = null; gpsMeldung = ''; weggetippt = '';
  karte?.zeigePosition(null);
}
function setzeFolge(an: boolean) {
  folge = an;
  $('ich').setAttribute('aria-pressed', String(an));
  merkeStand();
}
function starteGps() {
  stoppeGps();
  if (!('geolocation' in navigator) || !isSecureContext) {
    gpsMeldung = t('Dieser Browser gibt hier keinen Standort frei. Bitte wähle den Start von Hand.');
    return;
  }
  gpsMeldung = t('Standort wird gesucht …');
  gpsUhr = navigator.geolocation.watchPosition((g) => {
    const neu: Position = { punkt: [g.coords.longitude, g.coords.latitude], genauigkeit: g.coords.accuracy };
    const urteil = beurteile(neu, daten.grenze, GPS_MAX_UNGENAU_M);
    genau = urteil === 'gut';
    // Nur der erste brauchbare Standort darf die Ansicht ändern, nicht jede weitere Meldung.
    const vorher = zuletzt, erste = genau && (!position || vorlaeufig);
    zuletzt = urteil === 'ausserhalb' ? null : neu.punkt;
    karte?.zeigePosition(zuletzt && neu);
    if (genau && ich && letzterPunkt) gelaufen(letzterPunkt, neu.punkt);
    if (genau) letzterPunkt = neu.punkt;
    if (urteil === 'gut') { position = neu; gpsMeldung = ''; weggetippt = ''; if (!zustand.start || vorlaeufig) { zustand.start = 'gps'; vorlaeufig = false; } if (erste && zustand.start === 'gps') ordneNeu(); }
    else if (urteil === 'ausserhalb') { position = null; gpsMeldung = t('Du bist gerade nicht im Zoo. Bitte wähle den Start von Hand.'); }
    else {
      gpsMeldung = t('Dein Standort ist nur auf {0} m genau.', Math.round(neu.genauigkeit)) + ' ' +
        (position ? t('Die Route beginnt am letzten genauen Standort.') : t('Warte kurz im Freien oder wähle den Start von Hand.'));
    }
    if (urteil === 'ausserhalb') setzeFolge(false);
    const folgt = folge;
    aktualisiere(erste && zustand.start === 'gps' && !folgt && !behalteSicht);
    if (genau) behalteSicht = false;
    if (folgt && zuletzt) karte?.zentriere(zuletzt, !vorher);
  }, (f) => {
    genau = false;
    if (f.code === f.PERMISSION_DENIED) {
      setzeFolge(false);
      stoppeGps();
      gpsMeldung = t('Der Zugriff auf den Standort ist nicht erlaubt. Du kannst ihn in den Browser-Einstellungen freigeben oder den Start von Hand wählen.');
    } else {
      gpsMeldung = position ? t('Kein neuer Standort. Die Route beginnt am letzten genauen Standort.') : t('Dein Standort lässt sich gerade nicht bestimmen. Bitte wähle den Start von Hand.');
    }
    aktualisiere(false);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

function waehle(seite: Seite, w: Wahl) {
  if (seite === 'start') {
    vorlaeufig = false;
    // Der Punkt auf der Karte bleibt auch bei einem von Hand gewählten Start.
    if (w !== 'gps') gefragt = false; else if (!position) starteGps(); else weggetippt = '';
    zustand.start = w;
    if (w !== 'gps' || position) ordneNeu();
  } else zustand.ziel = w as Ort;
  aktualisiere();
  if (zustand.start && zustand.ziel) klappe(false);
}

// ---------- Zustand für heute ----------
const alterStand = lies().stand;
let bewegt = !!alterStand?.sicht; // Ausschnitt selbst gewählt
let behalteSicht = !!alterStand?.sicht;
let gemerkt = '', bereit = false;
/** Räumt das Betriebssystem die App ab, geht es genau hier weiter. Folgt die Karte dem Standort, bleibt der Ausschnitt weg: Er wäre der Standort. */
function merkeStand() {
  // Läuft die App über Nacht weiter, darf sie den Stand von gestern nicht als heutigen speichern.
  if (!bereit || abgelaufen()) return;
  const { start, ziel } = zustand, vonHand = start !== 'gps' ? start : null;
  const etwas = ziel || vonHand || gruppen.size || bewegt || folge || tourPlan() || tourLeiste(null);
  const stand: Stand | undefined = !etwas ? undefined : {
    ...(start ? { start: start === 'gps' ? 'gps' : start.id } : {}), ...(vonHand && vorlaeufig && vonHand.punkte.length === 1 ? { startPunkt: vonHand.punkte[0].punkt } : {}), ...(vorlaeufig ? { vorlaeufig } : {}),
    ...(ziel ? { ziel: ziel.id } : {}), ...(gruppen.size ? { gruppen: [...gruppen] } : {}), ...(folge ? { folge } : karte && !ich ? { sicht: karte.sicht() } : {}),
  };
  const neu = JSON.stringify(stand) ?? '';
  if (neu === gemerkt) return;
  gemerkt = neu;
  merke({ stand });
}
// Eine verlassene Seite lebt noch kurz weiter und würde sonst den Speicher der neuen überschreiben.
addEventListener('pagehide', () => { bereit = false; });
addEventListener('pageshow', (e) => { if (e.persisted) bereit = true; });
function stelleHer() {
  if (abgelaufen()) merke({});
  bereit = true;
  const s = alterStand, ort = (id?: string) => orte.find((o) => o.id === id && o.punkte.length) ?? null;
  if (!s) return;
  const von = ort(s.start);
  zustand.start = s.start === 'gps' ? 'gps' : von && s.startPunkt ? { ...von, punkte: [von.punkte.find((p) => p.punkt.join() === s.startPunkt!.join()) ?? { punkt: s.startPunkt, geprueft: false }] } : von;
  zustand.ziel = ort(s.ziel);
  vorlaeufig = !!s.vorlaeufig;
  for (const g of s.gruppen ?? []) document.querySelector<HTMLButtonElement>(`#gruppen [data-gruppe="${CSS.escape(g)}"]`)?.click();
  if (s.folge) { gefragt = true; setzeFolge(true); }
}
$('neu-anfangen').addEventListener('click', () => { bereit = false; merke({ stand: undefined, tour: undefined, merkliste: [], gesehen: [] }); location.reload(); });

// ---------- Ich-Perspektive ----------
let ich = false, stoppeLage = () => {}, kompass = false, wach: { release(): Promise<void> } | null = null;
let letzterPunkt: Punkt | null = null;
const kurs = (a: Punkt, b: Punkt) => rund(Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI);
/** Wohin die Route in den nächsten Metern führt, als Ersatz für den Kompass. */
function wegRichtung(): number | null {
  if (!letzte || !zustand.ziel) return null;
  const g = letzte.route.geometrie, ende = g.find((p) => haversine(g[0], p) > 12) ?? g.at(-1);
  return ende && ende !== g[0] ? kurs(g[0], ende) : null;
}
/** Ohne Kompass und ohne Route zählt, wohin man geht. */
function gelaufen(von: Punkt, nach: Punkt) { if (!kompass && wegRichtung() === null && haversine(von, nach) > 4) karte?.richte({ richtung: kurs(von, nach) }); }
const ichPunkt = () => zuletzt ?? (zustand.ziel ? letzte?.beginn ?? null : null);
function richteIch() {
  if (!ich) return;
  const punkt = ichPunkt(), r = kompass ? null : wegRichtung();
  if (!punkt) { beendeIch(); return; }
  karte?.richte({ punkt, ...(r === null ? {} : { richtung: r }) });
  const text = [zuletzt ? '' : t('Kein Standort: Blick vom Start der Route.'), kompass ? '' : t('Kein Kompass: Die Karte dreht sich mit der Route.')].filter(Boolean).join(' ');
  if ($('ich-hinweis').textContent !== text) $('ich-hinweis').textContent = text;
  $('ich-hinweis').hidden = !text || !kompassGeprueft;
}
let kompassGeprueft = false;
async function haltWach() {
  try { wach = await (navigator as { wakeLock?: { request(art: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { wach = null; }
}
function beendeIch() {
  ich = false; stoppeLage(); stoppeLage = () => {};
  karte?.beendeIch();
  document.body.classList.remove('ich-sicht');
  $('perspektive').setAttribute('aria-pressed', 'false');
  $('ich-hinweis').hidden = true;
  void wach?.release().catch(() => {}); wach = null;
}
$('perspektive').addEventListener('click', async () => {
  if (ich) { beendeIch(); aktualisiere(); return; }
  // Vor allem anderen: iOS verlangt die Frage unmittelbar nach dem Tippen.
  const darf = await erlaubeSensoren();
  const punkt = ichPunkt();
  if (!karte || !punkt) return;
  ich = true; kompass = false; kompassGeprueft = false;
  klappe(false); klappeGruppen(false);
  document.body.classList.add('ich-sicht');
  $('perspektive').setAttribute('aria-pressed', 'true');
  await karte.starteIch(punkt, wegRichtung() ?? 0);
  if (!ich) return;
  let r0: number | null = null;
  if (darf) stoppeLage = beobachteLage((richtung, neigung) => {
    if (richtung !== null) { if (!kompass) { kompass = true; richteIch(); } if (r0 === null || Math.abs(drehung(r0, richtung)) > 1) r0 = richtung; }
    karte?.richte({ neigung: kartenneigung(neigung), ...(r0 === null ? {} : { richtung: r0 }) });
  });
  setTimeout(() => { kompassGeprueft = true; richteIch(); }, 1500);
  if (gpsUhr === null) starteGps();
  void haltWach();
});

// ---------- Suche ----------
const dialog = $<HTMLDialogElement>('suche'), eingabe = $<HTMLInputElement>('eingabe');
let seite: Seite = 'start';

/** nur: Auswahl nach einem Tipp auf ein Gehege mit mehreren Tieren. */
function zeigeTreffer(nur?: Ort[]) {
  const zeile = (name: string, zusatz: string, w: Wahl, aus = false) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button';
    b.disabled = aus;
    const s = document.createElement('span'), k = document.createElement('small');
    s.textContent = name; k.textContent = zusatz;
    const z = document.createElement('i');
    z.setAttribute('aria-hidden', 'true');
    if (w && w !== 'gps') { z.dataset.zeichen = w.zeichen ?? ZEICHEN[w.id] ?? ''; z.style.setProperty('--welt', WELTEN[w.bereich].satt); if (BILDER[w.id]) { z.dataset.bild = ''; z.style.setProperty('--bild', `url("${BILDER[w.id]}")`); } }
    b.append(z, s, k);
    b.onclick = () => { dialog.close(); waehle(seite, w); };
    li.append(b);
    return li;
  };
  const zeilen = (os: Ort[], mitBereich: boolean) =>
    os.map((o) => zeile(o.name, !o.punkte.length ? t('Standort fehlt noch') : mitBereich ? t(o.bereich) : '', o, !o.punkte.length));
  const leer = !eingabe.value.trim() && !nur;
  const treffer = nur ?? suche(orte, eingabe.value).filter((o) => seite === 'ziel' || o.id !== NAECHSTE_WC);
  // Ohne Eingabe nach Themenwelten gegliedert, sonst nach Treffergüte.
  const liste = !leer ? zeilen(treffer, true) : Object.entries(WELTEN).flatMap(([welt, { satt }]) => {
    const kopf = document.createElement('li'), h = document.createElement('h3');
    kopf.className = 'welt';
    kopf.style.setProperty('--welt', satt);
    h.textContent = t(welt);
    kopf.append(h);
    return [kopf, ...zeilen(treffer.filter((o) => o.bereich === welt), false)];
  });
  if (seite === 'start' && leer) {
    const gps = zeile(t('Mein Standort'), t('per GPS'), 'gps');
    gps.className = 'gps';
    liste.unshift(gps);
  }
  if (!liste.length) { const li = document.createElement('li'); li.className = 'nichts'; li.textContent = t('Nichts mit diesem Namen gefunden.'); liste.push(li); }
  $('treffer').replaceChildren(...liste);
  $('treffer').scrollTop = 0;
}
function oeffneSuche(s: Seite, nur?: Ort[]) {
  seite = s;
  $('suche-titel').textContent = s === 'start' ? t('Wo startest du?') : t('Wohin möchtest du?');
  eingabe.value = '';
  zeigeTreffer(nur);
  dialog.showModal();
  // Bei einer kurzen Auswahl würde die Tastatur nur stören.
  if (nur) $('treffer').querySelector('button')?.focus(); else eingabe.focus();
}
// iOS verkleinert die Seite nicht, wenn die Tastatur aufgeht. Das Suchfeld soll darüber bleiben.
const sicht = window.visualViewport;
const passeSuche = () => {
  if (!sicht) return;
  dialog.style.setProperty('--hoehe', `${sicht.height}px`);
  dialog.style.setProperty('--oben', `${sicht.offsetTop}px`);
};
sicht?.addEventListener('resize', passeSuche);
sicht?.addEventListener('scroll', passeSuche);
passeSuche();

eingabe.addEventListener('input', () => zeigeTreffer());
$('suchform').addEventListener('submit', (e) => { e.preventDefault(); if (eingabe.value.trim()) $('treffer').querySelector<HTMLButtonElement>('button:not(:disabled)')?.click(); });
$('suche-zu').addEventListener('click', () => dialog.close());
$('start').addEventListener('click', () => oeffneSuche('start'));
$('ziel').addEventListener('click', () => oeffneSuche('ziel'));
$('von-hand').addEventListener('click', () => oeffneSuche('start'));
$('tauschen').addEventListener('click', () => {
  if (zustand.start === 'gps') return;
  [zustand.start, zustand.ziel] = [zustand.ziel, zustand.start];
  aktualisiere();
});
const haken = (id: string, an: boolean, tu: (an: boolean) => void) => {
  const e = $<HTMLInputElement>(id);
  e.checked = an;
  e.addEventListener('change', () => tu(e.checked));
};
haken('rollen', zustand.rollen, (an) => { zustand.rollen = an; merke({ rollen: an }); zeigeGruppen(); aktualisiere(); });
let kontrast = lies().kontrast ?? matchMedia('(prefers-contrast: more)').matches;
const setzeKontrast = () => { document.documentElement.classList.toggle('kontrast', kontrast); void karte?.setzeKontrast(kontrast); };
haken('kontrast', kontrast, (an) => { kontrast = an; merke({ kontrast: an }); setzeKontrast(); });
setzeKontrast();
$('sprache').textContent = englisch ? 'Deutsch' : 'English';
$('sprache').lang = englisch ? 'de' : 'en';
$('sprache').addEventListener('click', () => { merke({ sprache: englisch ? 'de' : 'en' }); location.reload(); });
const gruppen = new Set<string>();
/** Mit Rollstuhl sind die Aufzüge immer zu sehen. */
const zeigeGruppen = () => void karte?.zeigeGruppen(new Set([...gruppen, ...(zustand.rollen ? ['aufzug'] : [])]));
for (const b of document.querySelectorAll<HTMLButtonElement>('#gruppen button')) b.addEventListener('click', () => {
  const g = b.dataset.gruppe!, an = !gruppen.delete(g);
  if (an) gruppen.add(g);
  merkeStand();
  b.setAttribute('aria-pressed', String(an));
  $('gruppen-auf').classList.toggle('an', gruppen.size > 0);
  zeigeGruppen();
});
$('gruppen-auf').addEventListener('click', () => klappeGruppen(!$('gruppen').classList.contains('auf')));
$('uebersicht').addEventListener('click', () => { setzeFolge(false); karte?.passeEin([]); });
$('plan-start').addEventListener('click', () => oeffneSuche('start'));
$('wohin').addEventListener('click', () => oeffneSuche('ziel'));
$('weg').addEventListener('click', () => { zustand.ziel = null; aktualisiere(); $($('lage').hidden ? 'wohin' : 'lage-auf').focus(); });
for (const id of ['feld-auf', 'lage-auf']) $(id).addEventListener('click', () => klappe(true));
$('feld-zu').addEventListener('click', () => klappe(false));
$('karte').addEventListener('click', () => { klappe(false); klappeGruppen(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { klappe(false); klappeGruppen(false); } });
$('meldung-zu').addEventListener('click', () => { weggetippt = gpsMeldung; aktualisiere(false); });
$('ich').addEventListener('click', () => {
  if (folge && zuletzt) { setzeFolge(false); return; }
  gefragt = true;
  setzeFolge(true);
  if (zuletzt) karte?.zentriere(zuletzt, true);
  else { starteGps(); if (gpsUhr === null) setzeFolge(false); }
  weggetippt = '';
  aktualisiere(false);
});
$('info-auf').addEventListener('click', () => $<HTMLDialogElement>('info').showModal());
$('stand').textContent = stand;

function tippeAufTier(ids: string[]) {
  const wahl = orte.filter((o) => ids.includes(o.id) && o.punkte.length);
  if (wahl.length === 1) waehle('ziel', wahl[0]);
  else if (wahl.length) oeffneSuche('ziel', wahl);
}

starteListen({
  vomStart: (o) => wegZwischen(zustand.start, o), netz: (o) => netz(zustand.start, o),
  startName: () => (zustand.start === 'gps' ? (position ? t('Mein Standort') : null) : zustand.start?.name ?? null),
  brauchtStart: () => { if (!zustand.start) waehle('start', 'gps'); },
  waehleZiel: (o) => waehle('ziel', o),
  // Wer mit GPS geht, bleibt dabei.
  startetBei: (o) => { if (zustand.start !== 'gps' || !position) { waehle('start', o); vorlaeufig = true; } },
  zeigePlan: () => { zustand.ziel = null; klappe(false); aktualisiere(); if (!$('plan').hidden) $('plan-los').focus(); },
  startetHier: () => {
    if (genau) { zustand.start = 'gps'; vorlaeufig = false; return; }
    const o = zustand.ziel!;
    zustand.start = letzte?.ziel === o ? { ...o, punkte: [letzte.ende] } : o;
    vorlaeufig = true;
    if (gpsUhr === null) starteGps();
  },
  aktualisiere: () => aktualisiere(false),
});
stelleHer();
aktualisiere(false);
zeigeTermine();
// Mit der Uhr ändert sich auch, ob eine geplante Tour noch zu schaffen ist.
setInterval(() => { zeigeTermine(); if (!$('plan').hidden) aktualisiere(false); }, 10_000);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (abgelaufen()) { bereit = false; location.reload(); return; } zeigeTermine(); if (ich) void haltWach(); });
// Die Karte ist groß und braucht WebGL. Suche und Strecke funktionieren auch ohne sie.
import('./karte.ts').then(({ Kartenansicht }) => { 
  karte = new Kartenansicht($('karte'), tippeAufTier, (vonHand, ganz) => { if (vonHand) { bewegt = true; setzeFolge(false); } $('uebersicht').hidden = ganz; merkeStand(); });
  aktualisiere(!alterStand?.sicht);
  if (alterStand?.sicht) karte.setzeSicht(alterStand.sicht);
  if (gruppen.size || zustand.rollen) zeigeGruppen();
  if (kontrast) setzeKontrast();
  zeigeTermine();
  // Nur im Entwicklungsserver: Orte per Ziehen korrigieren. Der Build lässt den Zweig weg.
  if (import.meta.env.DEV) { const { map } = karte; map.once('load', () => void import('./entwickeln.ts').then((m) => m.starteBearbeitung(map))); }
})
  .catch((f: unknown) => { console.error(f); $('kartenfehler').hidden = false; });
// Nur wer den Standort schon freigegeben hat, sieht ihn sofort. Sonst fragt erst der Knopf danach.
void navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && gpsUhr === null) starteGps(); }, () => {});
if (zustand.start === 'gps' || folge) starteGps();
// Manche Handys melden nach Tastatur oder App-Wechsel eine veraltete Höhe oder lassen die Seite verschoben oder
// vergrößert stehen. Dann läge die untere Leiste außerhalb des Bildschirms.
const haupt = document.querySelector('main')!, ansicht = document.querySelector<HTMLMetaElement>('meta[name=viewport]')!, ansichtNormal = ansicht.content;
function haltLeiste() {
  if (document.querySelector('dialog[open]')) return;
  if (scrollY || scrollX) scrollTo(0, 0);
  if (!sicht) return;
  if (sicht.scale > 1.01) {
    ansicht.content = `${ansichtNormal}, maximum-scale=1`;
    setTimeout(() => { ansicht.content = ansichtNormal; }, 300);
    return;
  }
  haupt.style.bottom = '0px';
  const fehlt = haupt.getBoundingClientRect().bottom - (sicht.offsetTop + sicht.height);
  haupt.style.bottom = `${fehlt > 1 ? fehlt : 0}px`;
}
const pruefeLeiste = () => { haltLeiste(); for (const ms of [150, 600]) setTimeout(haltLeiste, ms); };
for (const e of ['resize', 'scroll']) sicht?.addEventListener(e, haltLeiste);
for (const e of ['resize', 'orientationchange', 'pageshow', 'focus']) addEventListener(e, pruefeLeiste);
document.addEventListener('visibilitychange', pruefeLeiste);
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', pruefeLeiste);
pruefeLeiste();
starteOffline($('neu'), $<HTMLButtonElement>('neu-laden'));
