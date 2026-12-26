// Orte per Ziehen korrigieren. Wird nur vom Entwicklungsserver geladen und fehlt in der fertigen App.
import { LngLat, Marker, type Map as Karte } from 'maplibre-gl';
import type { Position } from 'geojson';
import karteJson from '../data/karte.json';
import tiereJson from '../data/tiere.json';
import { haversine, type Punkt } from './lib/geo.ts';
import { WELTEN, ZEICHEN } from './welten.ts';
import './entwickeln.css';

interface Stelle { lat: number; lon: number; geprueft: boolean; hand?: boolean; neu?: boolean; vorschlag?: boolean }
interface Tier { id: string; name: string; bereich: string; hinweis: string; ziel?: string; orte?: Stelle[]; sichtpunkte: Stelle[] }
type Aenderung = { orte?: Stelle[]; sichtpunkte?: Stelle[]; geprueft?: boolean; zurueck?: Pick<Tier, 'hinweis' | 'orte' | 'sichtpunkte'> };

/** Ab dieser Verschiebung passen geschätzte Sichtpunkte nicht mehr zum Tier und werden neu vorgeschlagen. */
const NEU_AB_M = 25;
const punkt = (s: Stelle): Punkt => [s.lon, s.lat];
const stelle = (m: Marker): Stelle => { const { lng, lat } = m.getLngLat(); return { lat, lon: lng, geprueft: false, neu: true }; };

const tiere = new Map((tiereJson.tiere as Tier[]).map((t) => [t.id, t]));

/** Orte aus OSM für Tiere ohne eigene Orte, ein Eintrag je Gehege. */
function ausKarte(id: string): Stelle[] {
  type F = { geometry: { type: string; coordinates: unknown }; properties: { tiere?: string[] } };
  return ([...karteJson.flaechen.features, ...karteJson.punkte.features] as unknown as F[]).flatMap(({ geometry: g, properties: p }) => {
    const i = p.tiere?.indexOf(id) ?? -1;
    if (i < 0) return [];
    const ring = (g.type === 'Point' ? [g.coordinates] : (g.coordinates as Position[][])[0].slice(1)) as Position[];
    const [lon, lat] = [0, 1].map((k) => { const w = ring.map((q) => q[k]); return (Math.min(...w) + Math.max(...w)) / 2; });
    // Mehrere Tiere im selben Gehege nebeneinander zeigen, sonst wären sie nicht zu greifen.
    return [{ lat, lon: lon + (i - (p.tiere!.length - 1) / 2) * 0.00012, geprueft: false }];
  });
}

export function starteBearbeitung(map: Karte) {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, id = '', text = '') => {
    const e = document.createElement(tag);
    if (id) e.id = id;
    e.textContent = text;
    return e;
  };
  const auf = el('button', 'orte-auf', 'Orte bearbeiten');
  auf.type = 'button';
  document.getElementById('kartenrahmen')!.append(auf);

  const feld = el('section', 'orte-feld');
  feld.hidden = true;
  const wahl = el('select', 'orte-wahl'), lage = el('p', 'orte-lage'), melde = el('p', 'orte-meldung');
  wahl.setAttribute('aria-label', 'Tier');
  melde.setAttribute('role', 'status');
  wahl.append(new Option('Tier wählen oder auf der Karte ziehen', ''),
    ...[...tiere.values()].sort((a, b) => a.name.localeCompare(b.name, 'de')).map((t) => new Option(t.name, t.id)));
  const haken = el('label', '', ' vor Ort geprüft'), geprueft = el('input', 'orte-geprueft');
  geprueft.type = 'checkbox';
  haken.prepend(geprueft);
  const knopf = (id: string, text: string, tu: () => void) => { const b = el('button', id, text); b.type = 'button'; b.onclick = tu; return b; };
  const dazu = knopf('orte-dazu', '+ Sichtpunkt', () => {
    const c = map.getCenter();
    sichern({ sichtpunkte: [...tier!.sichtpunkte, { lat: c.lat, lon: c.lng, geprueft: false, neu: true }] });
  });
  const weg = knopf('orte-weg', '− Sichtpunkt', () => { sichern({ sichtpunkte: tier!.sichtpunkte.filter((_, i) => i !== nr) }); });
  const zurueck = knopf('orte-zurueck', 'Rückgängig', () => {
    const v = verlauf.pop();
    if (v) { waehle(v.id); sichern({ zurueck: v }, false); }
  });
  const fertig = knopf('orte-fertig', 'Fertig', async () => { await kette; location.reload(); });
  const reihe = el('div', 'orte-knoepfe');
  dazu.title = 'Neuer Sichtpunkt in der Kartenmitte';
  weg.title = 'Angetippten Sichtpunkt löschen';
  reihe.append(dazu, weg, zurueck, haken, fertig);
  feld.append(wahl, lage, reihe, melde);
  document.querySelector('main')!.append(feld);

  let tier: Tier | null = null, nr = -1;
  let kette: Promise<void> = Promise.resolve();
  const verlauf: Tier[] = [];
  const marken = new Map<string, Marker[]>();
  let sichtmarken: Marker[] = [];

  function marke(klasse: string, text: string, titel: string, s: Stelle, tippen: () => void, gezogen: (m: Marker, von: Punkt) => void) {
    const e = el('div');
    e.className = klasse;
    e.dataset.text = text;
    e.title = titel;
    const m = new Marker({ element: e, draggable: true }).setLngLat(punkt(s)).addTo(map);
    let von = m.getLngLat();
    e.addEventListener('click', (x) => { x.stopPropagation(); tippen(); });
    m.on('dragstart', () => { von = LngLat.convert(punkt(s)); });
    m.on('dragend', () => gezogen(m, [von.lng, von.lat]));
    return m;
  }

  function zeichneTier(t: Tier) {
    marken.get(t.id)?.forEach((m) => m.remove());
    if (t.id === 'gondwanaland') return;
    const orte = t.orte ?? ausKarte(t.id);
    marken.set(t.id, orte.map((s, i) => {
      const m = marke('ort-marke', ZEICHEN[t.id] ?? '●', t.name, s, () => waehle(t.id), (x, von) => {
        waehle(t.id);
        const neu = orte.map((o, j) => (j === i ? stelle(x) : o));
        const a: Aenderung = { orte: neu };
        if (!t.ziel && haversine(von, punkt(neu[i])) > NEU_AB_M) {
          // Nur geschätzte Sichtpunkte dieses Geheges ersetzen, geprüfte und die anderer Gehege bleiben.
          const naechster = (p: Punkt) => orte.reduce((b, o, j) => (haversine(p, punkt(o)) < haversine(p, punkt(orte[b])) ? j : b), 0);
          a.sichtpunkte = [...t.sichtpunkte.filter((q) => q.geprueft || naechster(punkt(q)) !== i), { ...neu[i], vorschlag: true }];
        }
        sichern(a);
      });
      m.getElement().dataset.id = t.id;
      m.getElement().dataset.name = t.name;
      m.getElement().style.setProperty('--welt', WELTEN[t.bereich].satt);
      return m;
    }));
  }

  function zeichneAuswahl() {
    sichtmarken.forEach((m) => m.remove());
    sichtmarken = (tier?.sichtpunkte ?? []).map((s, i) => {
      const m = marke('sicht-marke', String(i + 1), `Sichtpunkt ${i + 1}`, s, () => { nr = i; zeichneAuswahl(); }, (x) => {
        nr = i;
        sichern({ sichtpunkte: tier!.sichtpunkte.map((q, j) => (j === i ? stelle(x) : q)) });
      });
      m.getElement().classList.toggle('gewaehlt', i === nr);
      return m;
    });
    for (const [id, ms] of marken) for (const m of ms) m.getElement().classList.toggle('gewaehlt', id === tier?.id);
    wahl.value = tier?.id ?? '';
    const alle = [...tier?.orte ?? [], ...tier?.sichtpunkte ?? []];
    geprueft.disabled = !alle.length;
    geprueft.checked = alle.length > 0 && alle.every((s) => s.geprueft);
    dazu.disabled = !tier || !!tier.ziel;
    weg.disabled = nr < 0 || (tier?.sichtpunkte.length ?? 0) < 2;
    zurueck.disabled = !verlauf.length;
    lage.textContent = !tier ? 'Abzeichen = Tiere. Nach der Auswahl erscheinen die Sichtpunkte, an denen Routen enden.'
      : tier.ziel ? 'Routen führen zum Eingang der Halle. Hier lässt sich nur der Platz in der Halle verschieben.'
        : tier.id === 'gondwanaland' ? 'Sichtpunkt 1 ist der Eingang der Halle, an dem alle Routen dorthin enden.'
          : 'Nummern = Sichtpunkte, sie rasten auf dem nächsten Weg ein.';
  }

  function waehle(id: string) {
    if (tier?.id !== id) nr = -1;
    tier = tiere.get(id) ?? null;
    zeichneAuswahl();
  }

  function sichern(a: Aenderung, merken = true) {
    const { id } = tier!;
    const vorher = tier!;
    melde.className = '';
    melde.textContent = 'Speichert …';
    // Bis zur Antwort nichts Neues annehmen, sonst baut die nächste Änderung auf einem alten Stand auf.
    document.body.classList.add('speichert');
    feld.inert = true;
    kette = kette.then(async () => {
      try {
        const r = await fetch('/__ort', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...a }) });
        const antwort = await r.text();
        if (!r.ok) throw new Error(antwort);
        const t = JSON.parse(antwort) as Tier;
        tiere.set(id, t);
        if (merken) verlauf.push(vorher);
        melde.textContent = `${t.name} gespeichert.`;
      } catch (f) {
        if (!merken) verlauf.push(a.zurueck as Tier);
        melde.className = 'fehler';
        melde.textContent = `Nicht gespeichert: ${(f as Error).message}`;
      }
      document.body.classList.remove('speichert');
      feld.inert = false;
      nr = Math.min(nr, tiere.get(id)!.sichtpunkte.length - 1);
      zeichneTier(tiere.get(id)!);
      waehle(id);
    });
  }

  wahl.onchange = () => {
    waehle(wahl.value);
    const s = tier && (tier.orte ?? ausKarte(tier.id))[0];
    if (s) map.easeTo({ center: punkt(s), zoom: Math.max(map.getZoom(), 18) });
  };
  geprueft.onchange = () => sichern({ geprueft: geprueft.checked });
  const beiZoom = () => document.body.classList.toggle('orte-namen', map.getZoom() >= 17.3);

  auf.onclick = () => {
    auf.hidden = true;
    feld.hidden = false;
    document.body.classList.add('bearbeiten');
    for (const l of map.getStyle().layers) if (/^(tiere-|route|zubringer)/.test(l.id)) map.setLayoutProperty(l.id, 'visibility', 'none');
    for (const t of tiere.values()) zeichneTier(t);
    map.on('zoom', beiZoom);
    beiZoom();
    zeichneAuswahl();
    // Das Feld ist höher als das normale: ganzen Zoo neu einpassen.
    document.getElementById('uebersicht')!.click();
  };
}
