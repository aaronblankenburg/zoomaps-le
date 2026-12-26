// Hier statt in karte.ts: schlüge das Nachladen fehl, käme die ganze Karte nicht.
import 'maplibre-gl/dist/maplibre-gl.css';
import './stil.css';
import { GEHTEMPO_KMH, GPS_MAX_ABSTAND_M, GPS_MAX_UNGENAU_M, MAX_ABSTAND_M } from './konfig.ts';
import { graph, halle, karte as daten, NAECHSTE_WC, orte, stand, type Ort } from './daten.ts';
import { haversine, imRing, type Punkt } from './lib/geo.ts';
import { aufKante, finde, gehminuten, type Lage } from './lib/route.ts';
import { beurteile, type Position } from './lib/standort.ts';
import { suche } from './lib/suche.ts';
import type { Kartenansicht } from './karte.ts';
import { BILDER } from './bilder.ts';
import { WELTEN, ZEICHEN } from './welten.ts';
import { starteOffline } from './offline.ts';

type Wahl = Ort | 'gps' | null;
type Seite = 'start' | 'ziel';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const zustand = { start: null as Wahl, ziel: null as Ort | null, ohneTreppen: false };
let position: Position | null = null; // letzte brauchbare Position
let gpsMeldung = '';
let gpsUhr: number | null = null;
let karte: Kartenansicht | null = null;

// ---------- Route ----------
interface Kandidat { lage: Lage; ort: Punkt; geprueft: boolean }
const optionen = () => ({ ohneTreppen: zustand.ohneTreppen });

function lagen(w: Wahl): Kandidat[] {
  if (w === 'gps') {
    if (!position) return [];
    const lage = aufKante(graph, position.punkt, { ...optionen(), max: GPS_MAX_ABSTAND_M, innenAufschlag: imRing(position.punkt, halle) ? 0 : 10 });
    return lage ? [{ lage, ort: position.punkt, geprueft: true }] : [];
  }
  return (w?.punkte ?? []).flatMap((s) => {
    let lage = aufKante(graph, s.punkt, { max: MAX_ABSTAND_M });
    // Liegt der Sichtpunkt auf einer Treppe, zählt nur ein stufenloser Weg direkt daneben.
    if (lage?.kante.treppe && zustand.ohneTreppen) lage = aufKante(graph, s.punkt, { ...optionen(), max: 5 });
    return lage ? [{ lage, ort: s.punkt, geprueft: s.geprueft }] : [];
  });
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
  for (const [seite, w, leer] of [['start', start, 'Tier oder Standort wählen'], ['ziel', ziel, 'Tier oder Ort wählen']] as const) {
    const s = $(seite).querySelector('span')!;
    s.textContent = w === 'gps' ? 'Mein Standort' : w?.name ?? leer;
    $(seite).classList.toggle('leer', !w);
  }
  $<HTMLButtonElement>('tauschen').disabled = start === 'gps' || (!start && !ziel);

  const m = $('meldung');
  m.hidden = start !== 'gps' || !gpsMeldung;
  if (m.firstElementChild!.textContent !== gpsMeldung) m.firstElementChild!.textContent = gpsMeldung;

  const aus = $('ergebnis');
  const von = lagen(start), nach = lagen(ziel);
  const inhalt: HTMLElement[] = [];
  const route = start && ziel ? finde(graph, von.map((k) => k.lage), nach.map((k) => k.lage), optionen()) : null;

  if (route) {
    const [s, z] = [von[route.start], nach[route.ziel]];
    if (route.meter < 5) inhalt.push(absatz('gross', 'Du bist schon da'));
    else {
      const p = absatz('gross', `${gehminuten(route.meter, GEHTEMPO_KMH)} Min.`);
      const strecke = document.createElement('span');
      strecke.textContent = meterText(route.meter);
      p.append(' ', strecke);
      inhalt.push(p);
    }
    const hinweise = [route.treppen ? 'Route führt über Treppen.' : '', ziel!.hinweis, z.geprueft || ziel!.hinweis.includes('nur ungefähr') ? '' : 'Der Sichtpunkt ist geschätzt und noch nicht vor Ort geprüft.'].filter(Boolean);
    if (hinweise.length) inhalt.push(absatz('hinweis', hinweise.join(' ')));
    const zubringer = [s, z].filter((k) => haversine(k.ort, k.lage.punkt) > 2).map((k): [Punkt, Punkt] => [k.ort, k.lage.punkt]);
    karte?.zeige(route.geometrie, start === 'gps' ? null : s.ort, z.ort, zubringer);
    if (einpassen) karte?.passeEin([...route.geometrie, s.ort, z.ort]);
  } else {
    if (start && ziel && von.length + (start === 'gps' ? 0 : 1) > 0) {
      inhalt.push(absatz('gross', 'Keine Route gefunden'));
      inhalt.push(absatz('hinweis', zustand.ohneTreppen ? 'Ohne Treppen ist dieses Ziel nicht erreichbar.' : 'Zwischen diesen Punkten ist kein offener Weg bekannt.'));
    } else if (start === 'gps' && position && !von.length) {
      inhalt.push(absatz('hinweis', 'In deiner Nähe ist kein Weg bekannt. Bitte wähle den Start von Hand.'));
    }
    const p = start !== 'gps' && start?.punkte.length === 1 ? start.punkte[0].punkt : null;
    karte?.zeige(null, p, ziel?.punkte.length === 1 ? ziel.punkte[0].punkt : null);
  }
  // Nur bei Änderung ersetzen, sonst liest der Screenreader jede GPS-Meldung vor.
  const text = inhalt.map((e) => e.textContent).join('|');
  if (aus.dataset.text !== text) { aus.dataset.text = text; aus.replaceChildren(...inhalt); }
}

// ---------- Standort ----------
function stoppeGps() {
  if (gpsUhr !== null) navigator.geolocation.clearWatch(gpsUhr);
  gpsUhr = null; position = null; gpsMeldung = '';
  karte?.zeigePosition(null);
}
function starteGps() {
  stoppeGps();
  if (!('geolocation' in navigator) || !isSecureContext) {
    gpsMeldung = 'Dieser Browser gibt hier keinen Standort frei. Bitte wähle den Start von Hand.';
    return;
  }
  gpsMeldung = 'Standort wird gesucht …';
  gpsUhr = navigator.geolocation.watchPosition((g) => {
    const neu: Position = { punkt: [g.coords.longitude, g.coords.latitude], genauigkeit: g.coords.accuracy };
    const urteil = beurteile(neu, daten.grenze, GPS_MAX_UNGENAU_M);
    karte?.zeigePosition(urteil === 'ausserhalb' ? null : neu);
    const erste = !position;
    if (urteil === 'gut') { position = neu; gpsMeldung = ''; }
    else if (urteil === 'ausserhalb') { position = null; gpsMeldung = 'Du bist gerade nicht im Zoo. Bitte wähle den Start von Hand.'; }
    else {
      gpsMeldung = `Dein Standort ist nur auf ${Math.round(neu.genauigkeit)} m genau. ` +
        (position ? 'Die Route beginnt am letzten genauen Standort.' : 'Warte kurz im Freien oder wähle den Start von Hand.');
    }
    aktualisiere(erste);
  }, (f) => {
    if (f.code === f.PERMISSION_DENIED) {
      stoppeGps();
      gpsMeldung = 'Der Zugriff auf den Standort ist nicht erlaubt. Du kannst ihn in den Browser-Einstellungen freigeben oder den Start von Hand wählen.';
    } else {
      gpsMeldung = position ? 'Kein neuer Standort. Die Route beginnt am letzten genauen Standort.' : 'Dein Standort lässt sich gerade nicht bestimmen. Bitte wähle den Start von Hand.';
    }
    aktualisiere(false);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

function waehle(seite: Seite, w: Wahl) {
  if (seite === 'start') {
    if (w === 'gps') starteGps(); else stoppeGps();
    zustand.start = w;
  } else zustand.ziel = w as Ort;
  aktualisiere();
}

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
    os.map((o) => zeile(o.name, !o.punkte.length ? 'Standort fehlt noch' : mitBereich ? o.bereich : '', o, !o.punkte.length));
  const leer = !eingabe.value.trim() && !nur;
  const treffer = nur ?? suche(orte, eingabe.value).filter((o) => seite === 'ziel' || o.id !== NAECHSTE_WC);
  // Ohne Eingabe nach Themenwelten gegliedert, sonst nach Treffergüte.
  const liste = !leer ? zeilen(treffer, true) : Object.entries(WELTEN).flatMap(([welt, { satt }]) => {
    const kopf = document.createElement('li'), h = document.createElement('h3');
    kopf.className = 'welt';
    kopf.style.setProperty('--welt', satt);
    h.textContent = welt;
    kopf.append(h);
    return [kopf, ...zeilen(treffer.filter((o) => o.bereich === welt), false)];
  });
  if (seite === 'start' && leer) {
    const gps = zeile('Mein Standort', 'per GPS', 'gps');
    gps.className = 'gps';
    liste.unshift(gps);
  }
  if (!liste.length) { const li = document.createElement('li'); li.className = 'nichts'; li.textContent = 'Nichts mit diesem Namen gefunden.'; liste.push(li); }
  $('treffer').replaceChildren(...liste);
  $('treffer').scrollTop = 0;
}
function oeffneSuche(s: Seite, nur?: Ort[]) {
  seite = s;
  $('suche-titel').textContent = s === 'start' ? 'Wo startest du?' : 'Wohin möchtest du?';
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
$('ohne-treppen').addEventListener('change', (e) => { zustand.ohneTreppen = (e.target as HTMLInputElement).checked; aktualisiere(); });
const gruppen = new Set<string>();
for (const b of document.querySelectorAll<HTMLButtonElement>('#gruppen button')) b.addEventListener('click', () => {
  const g = b.dataset.gruppe!, an = !gruppen.delete(g);
  if (an) gruppen.add(g);
  b.setAttribute('aria-pressed', String(an));
  void karte?.zeigeGruppen(gruppen);
});
$('uebersicht').addEventListener('click', () => karte?.passeEin([]));
$('info-auf').addEventListener('click', () => $<HTMLDialogElement>('info').showModal());
$('stand').textContent = stand;

function tippeAufTier(ids: string[]) {
  const wahl = orte.filter((o) => ids.includes(o.id) && o.punkte.length);
  if (wahl.length === 1) waehle('ziel', wahl[0]);
  else if (wahl.length) oeffneSuche('ziel', wahl);
}

aktualisiere(false);
// Die Karte ist groß und braucht WebGL. Suche und Strecke funktionieren auch ohne sie.
import('./karte.ts').then(({ Kartenansicht }) => { 
  karte = new Kartenansicht($('karte'), tippeAufTier);
  aktualisiere();
  if (gruppen.size) void karte.zeigeGruppen(gruppen);
  // Nur im Entwicklungsserver: Orte per Ziehen korrigieren. Der Build lässt den Zweig weg.
  if (import.meta.env.DEV) { const { map } = karte; map.once('load', () => void import('./entwickeln.ts').then((m) => m.starteBearbeitung(map))); }
})
  .catch((f: unknown) => { console.error(f); $('kartenfehler').hidden = false; });
starteOffline($('neu'), $<HTMLButtonElement>('neu-laden'));
