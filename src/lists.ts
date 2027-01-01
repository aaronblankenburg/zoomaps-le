/** Dialog with changing content: day plan, nearby, my tour, directions as text. */
import sessionsJson from '../data/sessions.json';
import { NEAREST_WC, places, type Place } from './data.ts';
import { WALKING_SPEED_KMH, TOUR_MAX_STOPS } from './config.ts';
import { walkMinutes, type Route } from './lib/route.ts';
import { loadSaved, saveState } from './lib/storage.ts';
import { isStale, minutes, dayPlan, zooMinutes, type Session } from './lib/sessions.ts';
import { planTour, type Stop, type Distances } from './lib/tour.ts';
import { schedule, STOP_MIN, SESSION_MIN, type Leg } from './lib/schedule.ts';
import { timeStatus, type OpeningHours } from './lib/opening-hours.ts';
import openingHoursJson from '../data/opening-hours.json';
import noticesJson from '../data/notices.json';
import { noticesFor } from './lib/notices.ts';
import { describe } from './lib/directions.ts';
import type { Sign } from './map.ts';
import { IMAGES } from './images.ts';
import { t } from './language.ts';
import { ZONES, ICONS, badgeColor } from './zones.ts';

export interface Host {
  /** Path from the chosen start, null without a start or without a path. */
  fromStart(target: Place): Route | null;
  /** Paths from the start and between all viewpoints of these places. points: their numbers per place. */
  network(places: Place[]): { points: number[][]; paths: Distances };
  startName(): string | null;
  /** Chooses GPS as the start if there is none yet. */
  needsStart(): void;
  chooseTarget(o: Place): void;
  /** Card of the place below the map, without a route yet. */
  showPlace(o: Place): void;
  startsAt(o: Place): void;
  /** Next section of the tour: from the position, without GPS exactly from the last end point. */
  startsHere(): void;
  /** Clears the target and shows the whole planned tour. */
  showPlan(): void;
  rerender(): void;
}
let u: Host;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const dialog = $<HTMLDialogElement>('list');
const byId = new Map(places.map((o) => [o.id, o]));

export function el(kind: string, className = '', ...content: (string | Node)[]) {
  const e = document.createElement(kind);
  if (className) e.className = className;
  e.append(...content);
  return e;
}
const paragraph = (text: string) => el('p', 'hint', text);
const minutesText = (r: Route | null) => (r ? t('{0} Min. Weg', walkMinutes(r.metres, WALKING_SPEED_KMH)) : '');

/** Round badge with an image or emoji, otherwise a dot in the colour of the zone. */
export function badge(o: Pick<Place, 'id' | 'zone' | 'icon'>) {
  const z = el('i', 'badge');
  z.setAttribute('aria-hidden', 'true');
  z.dataset.icon = o.icon ?? ICONS[o.id] ?? '';
  if (IMAGES[o.id]) { z.dataset.image = ''; z.style.setProperty('--image', `url("${IMAGES[o.id]}")`); }
  z.style.setProperty('--zone', badgeColor(o.id, o.zone));
  return z;
}

export function row(o: Pick<Place, 'id' | 'zone' | 'icon'>, name: string, extra: string, onClick: () => void, time = '', image?: Node) {
  const b = el('button', 'row') as HTMLButtonElement;
  b.type = 'button';
  b.append(time ? el('b', '', time) : image ?? badge(o));
  b.append(el('span', '', name, ...(extra ? [el('small', '', extra)] : [])));
  b.onclick = onClick;
  return el('li', '', b);
}
const section = (title: string, rows: Node[]) => (rows.length ? [el('h3', '', title), el('ul', '', ...rows)] : []);

let renderOpen: (() => (Node | string)[]) | null = null;
/** fixed: the content does not depend on time and position and is not refreshed. */
export function show(title: string, content: () => (Node | string)[], fixed = false) {
  renderOpen = fixed ? null : content;
  $('list-title').textContent = title;
  $('list-content').replaceChildren(...content());
  $('list-content').scrollTop = 0;
  if (!dialog.open) dialog.showModal();
}
/** New position or minute: refresh an open list without losing the focus. */
export function refreshList() {
  if (!dialog.open || !renderOpen) return;
  const k = $('list-content'), fresh = el('div', '', ...renderOpen());
  if (fresh.innerHTML === k.innerHTML) return;
  const buttons = () => [...k.querySelectorAll<HTMLElement>('button, input')];
  const index = buttons().indexOf(document.activeElement as HTMLElement), scrollPos = k.scrollTop;
  k.replaceChildren(...fresh.childNodes);
  k.scrollTop = scrollPos;
  if (index >= 0) buttons()[index]?.focus();
}
export const goTo = (o: Place) => { dialog.close(); u.chooseTarget(o); };

// ---------- Sessions ----------
const sessions = sessionsJson.sessions as Session[];
const now = () => new Date(Date.now());
const kindText = (x: Session) => x.kind.map((a) => t(a === 'F' ? 'Fütterung' : 'Kommentierung')).join(' + ');
/** One word for the line above the map, to make clear what it is about. */
const shortKind = (l: Session[]) => (l.every((x) => x.kind.includes('F')) ? t('Fütterung') : l.some((x) => x.kind.includes('F')) ? t('Termine') : t('Kommentierung'));
const names = (l: Session[]) => l.map((x) => t(x.name)).join(', ');
const inMin = (x: Session) => minutes(x.time) - zooMinutes(now());
const duration = (m: number) => (m < 60 ? t('in {0} Min.', m) : t('in {0} Std. {1} Min.', Math.floor(m / 60), m % 60));

function today(): (Node | string)[] {
  const p = dayPlan(sessions, zooMinutes(now()));
  const one = (x: Session, past = false) => {
    const o = byId.get(x.target)!, m = inMin(x), r = past ? null : u.fromStart(o);
    const path = r && m > 0 && walkMinutes(r.metres, WALKING_SPEED_KMH) > m ? t('{0} Min. Weg, das wird zu knapp', walkMinutes(r.metres, WALKING_SPEED_KMH)) : minutesText(r);
    const li = row(o, t(x.name), [kindText(x), t(x.where), !past && m > 0 ? duration(m) : '', path].filter(Boolean).join(' · '), () => goTo(o), x.time);
    if (past) li.className = 'past';
    return li;
  };
  const link = el('a', '', t('Zeiten auf der Seite des Zoos')) as HTMLAnchorElement;
  link.href = sessionsJson.source; link.target = '_blank'; link.rel = 'noopener';
  return [
    ...(p.ongoing.length + p.nearest.length ? [] : [el('p', '', t('Für heute sind alle Termine vorbei.'))]),
    ...section(t('Gerade begonnen'), p.ongoing.map((x) => one(x))), ...section(t('Als Nächstes'), p.nearest.map((x) => one(x))),
    ...section(t('Später'), p.later.map((x) => one(x))), ...section(t('Vorbei'), p.past.map((x) => one(x, true))),
    paragraph(t('Zeiten vom {0}. Der Zoo kann sie ändern, tagesaktuell stehen sie an den Info-Punkten. Wie lange ein Termin dauert, gibt der Zoo nicht an.', sessionsJson.asOf.split('-').reverse().join('.'))),
    ...(isStale(sessionsJson.asOf, now()) ? [el('p', 'warning', t('Diese Zeiten sind älter als drei Monate und können überholt sein.'))] : []),
    el('p', 'hint', link),
  ];
}
export const showToday = () => show(t('Fütterungen & Kommentierungen'), today);

/** Short version for the map: two lines plus signs at the places. */
export function sessionStatus(): { top: string; below: string; signs: Sign[] } {
  const p = dayPlan(sessions, zooMinutes(now()));
  const n = p.nearest[0];
  const texts = p.ongoing.length ? [t('{0} jetzt: {1}', shortKind(p.ongoing), names(p.ongoing)), n ? `${n.time} ${names(p.nearest)}` : t('Danach heute nichts mehr')]
    : n ? [`${shortKind(p.nearest)} ${duration(inMin(n))}`, `${n.time} ${names(p.nearest)}`] : [t('Fütterungen'), t('Für heute vorbei')];
  const signs = new Map<string, Sign>();
  const add = (x: Session, className: string) => {
    if (signs.has(x.target)) return;
    const o = byId.get(x.target)!, time = className === 'running' ? t('Jetzt') : x.time;
    signs.set(x.target, { place: x.target, className, icon: ICONS[x.animal ?? x.target], image: IMAGES[x.animal ?? x.target], text: time, extra: t(x.name), announcement: `${time}, ${t(x.name)}, ${kindText(x)}, ${t(x.where)}`, click: () => u.showPlace(o) });
  };
  for (const x of p.ongoing) add(x, 'running');
  for (const x of p.nearest) add(x, 'next');
  for (const x of p.later) if (inMin(x) <= 60) add(x, 'later');
  return { top: texts[0], below: texts[1], signs: [...signs.values()] };
}
/** What still takes place today at the chosen target. */
/** What the zoo currently announces for these places. */
export const noticesAt = (l: Place[]) => noticesFor(noticesJson.notices, l.map((o) => o.id), now()).map((x) => t(x));
export function sessionsAt(o: Place): string {
  const l = sessions.filter((x) => x.target === o.id && inMin(x) > 0);
  return l.length ? t('Heute hier: {0}.', l.map((x) => `${x.time} ${kindText(x)}`).join(', ')) : '';
}

// ---------- Nearby ----------
function nearby(): Node[] {
  const start = u.startName();
  if (!start) return [el('p', '', t('Dein Standort wird gesucht. Du kannst den Start auch von Hand wählen, dann siehst du hier, was dort in der Nähe ist.'))];
  const reachable = places.filter((o) => o.id !== NEAREST_WC && o.points.length).map((o) => ({ o, r: u.fromStart(o) })).filter((x): x is { o: Place; r: Route } => !!x.r)
    .sort((a, b) => a.r.metres - b.r.metres);
  const rows = (l: typeof reachable) => l.map(({ o, r }) => row(o, o.name, minutesText(r), () => goTo(o)));
  const group = (title: string, matches: (o: Place) => boolean, count: number) => section(title, rows(reachable.filter((x) => matches(x.o)).slice(0, count)));
  return [
    paragraph(t('Gehzeit ab {0}', start)),
    ...group(t('Tiere'), (o) => !o.kind && o.zone !== 'Eingang und Ausgang', 6),
    ...group(t('Toiletten (WC)'), (o) => o.kind === 'wc', 2),
    ...group(t('Essen und Trinken'), (o) => o.kind === 'food', 3),
    ...group(t('Spielplätze'), (o) => o.kind === 'playground', 2),
    ...group(t('Aufzüge'), (o) => o.kind === 'lift', 2),
  ];
}
export function showNearby() {
  if (!u.startName()) u.needsStart();
  show(t('In der Nähe'), nearby);
}

// ---------- My tour ----------
const openingHours = openingHoursJson as OpeningHours;
const wanted = new Set((loadSaved().wishlist ?? []).filter((id) => byId.get(id)?.points.length));
/** Visited and confirmed on a tour today. Never in wanted at the same time. */
const seen = new Set((loadSaved().seen ?? []).filter((id) => byId.has(id)));
const saveWanted = () => saveState({ wishlist: [...wanted], seen: [...seen] });
const isSeen = (h: Place[]) => h.every((o) => seen.has(o.id));
/** preview: planned but not set off yet. */
let tour: { stops: Place[][]; index: number; preview: boolean; sessions: (number | null)[] } | null = null;
let stages: Leg[] = [];
const EXIT = 'exit';
const planning = { sessions: false, exit: true, ...loadSaved().planning };
// Phones discard pages in the background. The tour should survive that.
const old = loadSaved().tour;
if (old?.stops?.[old.index] && old.stops.every((h) => h.length && h.every((id) => byId.get(id)?.points.length))) tour = { index: old.index, preview: !!old.preview, sessions: old.sessions ?? [], stops: old.stops.map((h) => h.map((id) => byId.get(id)!)) };
const saveTour = () => saveState({ tour: tour ? { index: tour.index, stops: tour.stops.map((h) => h.map((o) => o.id)), ...(tour.preview ? { preview: true } : {}), ...(tour.sessions.some((x) => x !== null) ? { sessions: tour.sessions } : {}) } : undefined });

export const isWanted = (id: string) => wanted.has(id);
/** Tick or untick, also from the encyclopedia. */
export function toggleWanted(id: string) {
  if (wanted.has(id)) wanted.delete(id); else { wanted.add(id); seen.delete(id); }
  saveWanted();
}
/** Places with the same viewpoints, such as two animals in one enclosure, are a single stop. */
function stops(): Place[][] {
  const byViewpoints = new Map<string, Place[]>();
  for (const id of wanted) {
    // Some sessions take place elsewhere than at the enclosure, such as at the Felsentribüne. The tour leads there then.
    const o = byId.get(id)!, venue = planning.sessions ? sessions.find((x) => x.animal === id && minutes(x.time) >= begin().start) : undefined;
    const present = venue ? [byId.get(venue.target)!, o] : [o], k = JSON.stringify(present[0].points);
    byViewpoints.set(k, [...new Set([...(byViewpoints.get(k) ?? []), ...present])]);
  }
  return [...byViewpoints.values()];
}
/** From when the tour is calculated: now or from the next opening. */
export function begin() {
  const z = timeStatus(openingHours, now(), 0, 1);
  return { start: z.when === 'open' ? zooMinutes(now()) : minutes(z.open), closing: minutes(z.closed) };
}
const sessionsOf = (h: Place[]) => sessions.filter((x) => h.some((o) => o.id === x.target));
const timesOf = (h: Place[]) => sessionsOf(h).map((x) => minutes(x.time)).sort((a, b) => a - b);
/** Is there anything left today to plan in for the ticked animals? */
const hasSessions = () => { const { start } = begin(); return sessions.some((x) => minutes(x.time) >= start && (wanted.has(x.target) || (x.animal && wanted.has(x.animal)))); };
const timeOfDay = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min) % 60).padStart(2, '0')}`;
const sessionText = (h: Place[], min: number) => { const x = sessionsOf(h).find((y) => minutes(y.time) === min); return x ? `${x.time} ${x.kind.includes('F') ? t('Fütterung') : t('Kommentierung')}` : ''; };
/** Best order from the current start. */
function sequence(h: Place[][]): Place[][] {
  const out = byId.get(EXIT)!, { points, paths } = u.network([...h.map(([o]) => o), out]);
  const stop = (x: Place[], i: number): Stop => ({ points: points[i], times: planning.sessions ? timesOf(x) : [], duration: STOP_MIN });
  const order = planTour(h.map(stop), paths, planning.exit ? { ...stop([out], h.length), duration: 0 } : null,
    planning.sessions ? { ...begin(), perStopMin: WALKING_SPEED_KMH * 1000 / 60 } : undefined).map((i) => h[i]);
  return planning.exit ? [...order, [out]] : order;
}
function planNow() {
  const start = u.startName() ? null : byId.get('main-entrance')!;
  if (start) u.startsAt(start);
  tour = { stops: sequence(stops()), index: 0, preview: true, sessions: [] };
  saveTour();
  dialog.close();
  u.showPlan();
}
/** Before setting off: new start, new order. */
export function reorder() {
  if (tour?.preview && wanted.size) { tour.stops = sequence(stops()); tour.sessions = []; saveTour(); }
}
/** Planned tour, as long as it has not started. */
export const tourPlan = () => (tour?.preview ? {
  stops: tour.stops.map((h) => h[0]),
  times: tour.stops.map((h) => (planning.sessions ? timesOf(h) : [])),
  toExit: tour.stops.at(-1)![0].id === EXIT,
  /** Clock times for the exact paths, in minutes per section. */
  compute: (paths: number[]) => {
    const { start } = begin();
    stages = schedule(start, paths, tour!.stops.map((h) => (planning.sessions ? timesOf(h) : [])), tour!.stops.map((h) => (h[0].id === EXIT ? 0 : STOP_MIN)));
    tour!.sessions = stages.map((e) => e.session);
  },
  go: () => { tour!.preview = false; saveTour(); u.chooseTarget(tour!.stops[0][0]); },
  closePanel: () => { tour = null; saveTour(); u.rerender(); },
} : null);
/** What still comes after the current stop. */
export const tourRemaining = (): Place[] => (tour && !tour.preview ? tour.stops.slice(tour.index + 1).map((h) => h[0]) : []);

/** Planned sessions, from the current stop on. */
export const tourTimes = () => tour!.stops.slice(tour!.index).map((_, i) => { const x = tour!.sessions[tour!.index + i] ?? null; return x === null ? [] : [x]; });

/** Checkboxes in the preview. */
export const options = {
  show() { $('with-sessions').parentElement!.hidden = !hasSessions(); $<HTMLInputElement>('with-sessions').checked = planning.sessions; $<HTMLInputElement>('to-exit').checked = planning.exit; },
  withSessions: () => planning.sessions && hasSessions(),
};
/** Timetable with sessions: what comes when, what does not work out and whether there is enough time before closing. */
export function planText(wayOut: number): { text: string; warns: boolean }[] {
  const h = tour!.stops, { start, closing } = begin(), z = timeStatus(openingHours, now(), 0, 1), end = (stages.at(-1)?.leave ?? start) + wayOut;
  const present = stages.flatMap((e, i) => (e.session === null ? [] : [`${timeOfDay(e.session)} ${stopName([h[i][0]])}`])), path = stages.flatMap((e, i) => (e.missed ? [stopName([h[i][0]])] : []));
  const waiting = stages.reduce((x, e) => x + (e.session === null ? 0 : e.session - e.arrive), 0);
  return [
    ...(present.length ? [{ text: t('Termine: {0}.', present.join(', ')), warns: false }] : []),
    ...(path.length ? [{ text: t('Termin nicht zu schaffen: {0}.', path.join(', ')), warns: true }] : []),
    { text: [z.when === 'open' ? '' : t(z.when === 'today' ? 'Ab Öffnung um {0} Uhr.' : 'Für morgen ab {0} Uhr.', clockText(z.open)), t('Fertig gegen {0}, der Zoo schließt um {1} Uhr.', timeOfDay(end), clockText(z.closed)),
      waiting >= 10 ? t('Dazwischen bleiben {0} frei.', durationText(Math.floor(waiting / 5) * 5)) : ''].filter(Boolean).join(' '), warns: end > closing },
  ];
}
export const durationText = (min: number) => (min < 60 ? t('{0} Min.', min) : t('{0} Std. {1} Min.', Math.floor(min / 60), min % 60));
const clockText = (z: string) => z.replace(/^0|:00$/g, '');
/** Does the walking time including the path to the exit still fit into the opening hours? */
export function tourTime(walkMin: number, count: number): { text: string; warns: boolean; feasible: boolean; isOpen: boolean; closed: string } {
  const z = timeStatus(openingHours, now(), walkMin, count), fives = (m: number) => Math.floor(m / 5) * 5;
  const when = z.when === 'open' ? t('Der Zoo schließt heute um {0} Uhr.', clockText(z.closed))
    : z.when === 'today' ? t('Der Zoo hat heute von {0} bis {1} Uhr geöffnet.', clockText(z.open), clockText(z.closed))
    : t('Der Zoo hat für heute geschlossen. Morgen ist von {0} bis {1} Uhr geöffnet.', clockText(z.open), clockText(z.closed));
  const verdict = z.verdict === 'enough' ? t('Zum Anschauen bleiben etwa {0}', durationText(z.rest < 10 ? z.rest : fives(z.rest)))
    : z.verdict === 'tight' ? t('Das wird knapp: Zum Anschauen bleiben höchstens {0} Min. je Halt.', Math.floor(z.rest / count))
    : t('Das ist nicht zu schaffen: Selbst ohne Anschauen fehlen etwa {0}', durationText(-z.rest));
  return { text: `${when} ${verdict}`, warns: z.verdict !== 'enough', feasible: z.verdict !== 'tooMuch', isOpen: z.when === 'open', closed: clockText(z.closed) };
}
const stopName = (h: Place[]) => h.map((o) => o.name).join(', ');

function tourContent(): Node[] {
  const out: Node[] = [];
  if (tour) {
    const l = tour.stops.map((h, i) => { const li = row(h[0], `${i + 1}. ${stopName(h)}`, [isSeen(h) ? t('gesehen') : i === tour!.index && !tour!.preview ? t('nächstes Ziel') : '', planning.sessions && tour!.preview && stages[i] ? t('gegen {0}', timeOfDay(stages[i].arrive)) : '', tour!.sessions[i] ? sessionText(h, tour!.sessions[i]!) : ''].filter(Boolean).join(' · '), () => { tour!.index = i; tour!.preview = false; saveTour(); goTo(h[0]); }); if (isSeen(h)) li.className = 'past'; return li; });
    out.push(...section(t('Deine Reihenfolge'), l));
  }
  const count = stops().length, go = el('button', 'primary', t(tour ? 'Tour neu planen' : 'Tour planen'), count ? ` (${count})` : '') as HTMLButtonElement;
  go.type = 'button';
  go.disabled = !count || count > TOUR_MAX_STOPS;
  go.onclick = planNow;
  if (planning.sessions) out.push(paragraph(t('Mit Terminen rechnet die App {0} Min. je Fütterung oder Kommentierung und {1} Min. für jeden anderen Halt.', SESSION_MIN, STOP_MIN)));
  out.push(paragraph(t('Kreuze an, was du sehen möchtest. Die App sucht eine Reihenfolge mit wenig Laufweg, ab deinem Start oder ab dem Eingang.')));
  // Sticks to the bottom of the list and can be reached from every scroll position.
  const bar = el('div', 'bottom-bar', ...(count > TOUR_MAX_STOPS ? [el('p', 'warning', t('Höchstens {0} Ziele auf einmal.', TOUR_MAX_STOPS))] : []), go);
  if (wanted.size || seen.size) {
    const reset = el('button', 'secondary', t('Auswahl löschen')) as HTMLButtonElement;
    reset.type = 'button';
    reset.onclick = () => { wanted.clear(); seen.clear(); tour = null; saveTour(); saveWanted(); refreshList(); u.rerender(); };
    bar.append(reset);
  }
  for (const zone of Object.keys(ZONES)) {
    const l = places.filter((o) => o.zone === zone && o.points.length && (!o.kind || o.kind === 'attraction') && zone !== 'Eingang und Ausgang').sort((a, b) => a.name.localeCompare(b.name, 'de')).map((o) => {
      const k = document.createElement('input');
      k.type = 'checkbox';
      k.toggleAttribute('checked', wanted.has(o.id));
      k.value = o.id;
      k.onchange = () => { if (k.checked !== wanted.has(o.id)) toggleWanted(o.id); refreshList(); };
      const times = sessions.filter((x) => x.target === o.id || x.animal === o.id).map((x) => x.time);
      return el('li', '', el('label', 'row', k, badge(o), el('span', '', o.name, ...(seen.has(o.id) ? [el('small', '', t('heute gesehen'))] : []), ...(times.length ? [el('small', '', t('Fütterung oder Kommentierung: {0}', times.join(', ')))] : []))));
    });
    out.push(...section(t(zone), l));
  }
  out.push(bar);
  return out;
}
export const showTour = () => show(t('Meine Tour'), tourContent);

/** Bar in the panel during a tour. */
export function tourBar(target: Place | null): { image: Node; text: string; short: string; present: boolean; session: number | null; button: string; next: () => void } | null {
  if (!tour) return null;
  if (tour.preview) return target ? { image: badge(target), present: false, session: null, short: '', text: t('Deine Tour ist geplant.'), button: t('Zurück zur Tour'), next: () => u.showPlan() } : null;
  const { stops: h, index } = tour, present = h[index].some((o) => o.id === target?.id), last = index === h.length - 1;
  const wayOut = h[index][0].id === EXIT, count = h.length - (h.at(-1)![0].id === EXIT ? 1 : 0), session = tour.sessions[index] ?? null, when = session === null ? '' : sessionText(h[index], session);
  return {
    image: badge(h[index][0]), session,
    present, short: wayOut ? t('Zum Ausgang') : [when, `${index + 1}/${count} ${stopName(h[index])}`].filter(Boolean).join(' · '),
    text: wayOut ? t('Zum Ausgang') : [t('Ziel {0} von {1}: {2}', index + 1, count, stopName(h[index])), when].filter(Boolean).join(' · '),
    button: t(!present ? 'Zurück zur Tour' : last ? 'Tour beenden' : 'Gesehen, weiter'),
    next: () => {
      if (!present) { u.chooseTarget(h[index][0]); return; }
      // Untick what was visited, so that a new plan only contains what is missing.
      for (const o of h[index]) if (o.id !== EXIT) { wanted.delete(o.id); seen.add(o.id); }
      saveWanted();
      if (last) { tour = null; saveTour(); u.rerender(); return; }
      tour!.index++;
      saveTour();
      u.startsHere();
      u.chooseTarget(h[index + 1][0]);
    },
  };
}
export const tourSigns = (): Sign[] => (tour?.stops ?? []).map((h, i) => ({
  place: h[0].id, className: isSeen(h) ? 'stop seen' : 'stop', icon: h[0].icon ?? ICONS[h[0].id], image: IMAGES[h[0].id], text: h[0].id === EXIT ? '' : String(i + 1), announcement: t('Halt {0}: {1}', i + 1, stopName(h)),
  click: () => { if (!tour!.preview) { tour!.index = i; saveTour(); } u.chooseTarget(h[0]); },
}));

// ---------- Directions as text ----------
const COMPASS = ['Norden', 'Nordosten', 'Osten', 'Südosten', 'Süden', 'Südwesten', 'Westen', 'Nordwesten'];
const ROTATION = { left: 'Links abbiegen', right: 'Rechts abbiegen', slightLeft: 'Halb links halten', slightRight: 'Halb rechts halten', back: 'Umkehren', go: '' };
export function showDirections(route: Route, target: Place) {
  const landmarks = places.filter((o) => o.id !== NEAREST_WC).flatMap((o) => o.points.map((p) => ({ name: o.name.replace(/ \(.*\)/, ''), point: p.point })));
  const steps = describe(route.geometry, landmarks).map((s) => {
    const m = Math.max(5, Math.round(s.metres / 5) * 5);
    if (s.compass !== undefined) return t('Gehe {0} m nach {1}.', m, t(COMPASS[s.compass]));
    const turn = t(ROTATION[s.direction]);
    return s.near ? t('{0} (bei {1}), dann {2} m.', turn, s.near, m) : t('{0}, dann {1} m.', turn, m);
  });
  show(t('Weg als Text'), () => [
    paragraph(t('Aus der Karte berechnet und noch nicht vor Ort geprüft.')),
    el('ol', 'steps', ...[...steps, t('Du bist am Ziel: {0}.', target.name)].map((s) => el('li', '', s))),
  ]);
}

export function startLists(host: Host) {
  u = host;
  $('list-close').addEventListener('click', () => dialog.close());
  $('now').addEventListener('click', showToday);
  $('nearby-open').addEventListener('click', showNearby);
  $('tour-open').addEventListener('click', showTour);
  for (const [id, key] of [['with-sessions', 'sessions'], ['to-exit', 'exit']] as const) $<HTMLInputElement>(id).addEventListener('change', (e) => {
    planning[key] = (e.target as HTMLInputElement).checked;
    saveState({ planning });
    reorder();
    u.showPlan();
  });
  $('plan-edit').addEventListener('click', showTour);
  $('hours-as-of').textContent = openingHours.asOf.split('-').reverse().join('.');
  $('tour-shortcut').addEventListener('click', showTour);
}
