// Here instead of in map.ts: if loading it failed there, the whole map would not appear.
import 'maplibre-gl/dist/maplibre-gl.css';
import './style.css';
import { AWAY_M, WALKING_SPEED_KMH, GPS_MAX_OFFSET_M, GPS_MAX_ERROR_M, MAX_OFFSET_M } from './config.ts';
import { GATES, graph, hall, map as mapData, NEAREST_WC, places, wheelchairWc, asOf, type Place } from './data.ts';
import { haversine, inRing, type Point } from './lib/geo.ts';
import { snapToEdge, usable, findRoute, walkMinutes, pathsFrom, type Offset, type Snap, type Route } from './lib/route.ts';
import { chooseViewpoints, type Distances } from './lib/tour.ts';
import { STOP_MIN } from './lib/schedule.ts';
import { isExpired, loadSaved, saveState, type Snapshot } from './lib/storage.ts';
import { rotation, mapPitch, rounded } from './lib/heading.ts';
import { watchAttitude, requestSensors } from './attitude.ts';
import { assess, distanceToZoo, type Position } from './lib/position.ts';
import { search } from './lib/search.ts';
import { hasInfo, minorSpecies, loadSpecies, whereText, showSpecies, showInfo, showEncyclopedia } from './encyclopedia.ts';
import { zooMinutes } from './lib/sessions.ts';
import type { MapHandle, Sign } from './map.ts';
import { IMAGES } from './images.ts';
import { ZONES, ICONS, badgeColor } from './zones.ts';
import { badge, isWanted, toggleWanted, begin, refreshList, startLists, sessionStatus, sessionsAt, noticesAt, durationText, options as planOptions, reorder, planText, tourBar, tourPlan, tourRemaining, tourSigns, tourTime, tourTimes, showDirections } from './lists.ts';
import { startOffline } from './offline.ts';
import { startSheet } from './sheet.ts';
import { isEnglish, t, translatePage } from './language.ts';

translatePage();
type Choice = Place | 'gps' | null;
type Side = 'start' | 'target';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const state = { start: null as Choice, target: null as Place | null, stepFree: !!loadSaved().stepFree };
let position: Position | null = null; // last usable position
let gpsMessage = '';
let gpsTimer: number | null = null;
let exact = false; // the last report was usable, so position is up to date
let provisional = false; // start only set as a substitute, the next good position replaces it
let away = false; // far from the zoo: the entrance stands in for the position
let asked = false; // position requested through the button on the map
let dismissed = ''; // notice that has already been closed
let latest: Point | null = null; // inaccurate ones too, as shown on the map
let follow = false; // map stays on the position until someone moves it
let mapView: MapHandle | null = null;
let shown: Place | null = null; // place whose card is open
const PIN = 'pin';
/** A point on the map that was pressed for longer. */
const makePin = (point: Point): Place => ({ id: PIN, name: t('Punkt auf der Karte'), zone: 'Service', hint: '', icon: '📍', points: [{ point, verified: true }] });

// ---------- Route ----------
interface Candidate { snap: Snap; place: Point; verified: boolean }
const options = () => ({ stepFree: state.stepFree });

const snapPosition = (p: Point) => snapToEdge(graph, p, { ...options(), max: GPS_MAX_OFFSET_M, indoorPenalty: inRing(p, hall) ? 0 : 10 });
function snaps(w: Choice): Candidate[] {
  if (w === 'gps') {
    if (!position) return [];
    const snap = snapPosition(position.point);
    return snap ? [{ snap, place: position.point, verified: true }] : [];
  }
  const points = w?.id === NEAREST_WC && state.stepFree ? wheelchairWc : w?.points ?? [];
  return points.flatMap((s) => {
    let snap = snapToEdge(graph, s.point, { max: MAX_OFFSET_M });
    // If the viewpoint lies on stairs, with a wheelchair only a step-free path right beside it counts.
    if (snap && !usable(snap.edge, options())) snap = snapToEdge(graph, s.point, { ...options(), max: 5 });
    return snap ? [{ snap, place: s.point, verified: s.verified }] : [];
  });
}

/** Searches from fixed viewpoints; the graph never changes. */
const fromPoint = new Map<string, ReturnType<typeof pathsFrom>>();
/** Paths from the start and between all viewpoints of the places. */
function network(from: Choice, targets: Place[]) {
  const perPlace = targets.map(snaps), all = perPlace.flat();
  let index = 0;
  const points = perPlace.map((l) => l.map(() => index++));
  const row = (distanceTo: ReturnType<typeof pathsFrom>) => all.map((k) => distanceTo(k.snap));
  const start = snaps(from).map((k) => row(pathsFrom(graph, k.snap, options())));
  const paths: Distances = [all.map((_, i) => start.reduce<Offset | null>((x, z) => (z[i] && (!x || z[i]!.value < x.value) ? z[i] : x), null))];
  for (const { snap, place } of all) {
    const k = `${state.stepFree} ${place}`;
    if (!fromPoint.has(k)) fromPoint.set(k, pathsFrom(graph, snap, options()));
    paths.push(row(fromPoint.get(k)!));
  }
  return { points, paths, all };
}
/** Fixes the viewpoint of each stop that makes the whole remaining track shortest. */
function assignViewpoints(from: Choice, stops: Place[], times: number[][]): Place[] {
  const { points, paths, all } = network(from, stops);
  const w = chooseViewpoints(stops.map((o, i) => ({ points: points[i], times: times[i], duration: o.id === 'exit' ? 0 : STOP_MIN })), paths, times.some((z) => z.length) ? { ...begin(), perStopMin: WALKING_SPEED_KMH * 1000 / 60 } : undefined);
  return stops.map((o, i) => { const p = w.points[i]; return p === null ? o : { ...o, points: [{ point: all[p].place, verified: all[p].verified }] }; });
}
const pathBetween = (a: Choice, b: Place) => findRoute(graph, snaps(a).map((k) => k.snap), snaps(b).map((k) => k.snap), options());
let last: { route: Route; target: Place; begin: Point; end: Place['points'][number] } | null = null;

/** Several stops in a row. Each section begins where the previous one ends. */
function track(from: Choice, stops: Place[]) {
  const s = { metres: 0, stairways: false, geometry: [] as Point[], connectors: [] as [Point, Point][], begin: null as Point | null, missing: [] as Place[], legs: [] as number[] };
  for (const o of stops) {
    const a = snaps(from), b = snaps(o), r = findRoute(graph, a.map((k) => k.snap), b.map((k) => k.snap), options());
    s.legs.push(r?.metres ?? 0);
    if (!r) { s.missing.push(o); continue; }
    const ends = [a[r.start], b[r.target]];
    s.metres += r.metres;
    s.stairways ||= !!r.stairways;
    s.geometry.push(...r.geometry);
    s.connectors.push(...ends.filter((k) => haversine(k.place, k.snap.point) > 2).map((k): [Point, Point] => [k.place, k.snap.point]));
    s.begin ??= ends[0].place;
    from = { ...o, points: [{ point: ends[1].place, verified: ends[1].verified }] };
  }
  return { ...s, end: from };
}
const exit = places.find((o) => o.id === 'exit')!, entrance = places.find((o) => o.id === 'main-entrance')!;
/** With 25 stops the calculation is not free, but GPS reports every second. */
function cachedLegs() {
  let old = '', value: { tour: ReturnType<typeof track>; wayOut: ReturnType<typeof track> };
  return (from: Choice, stops: Place[]) => {
    const placesText = (o: Choice) => (o === 'gps' ? position?.point.map((x) => x.toFixed(4)) : o?.points.map((p) => p.point));
    const fresh = JSON.stringify([state.stepFree, placesText(from), stops.map((o) => [o.id, placesText(o)])]);
    if (fresh !== old) { const tour = track(from, stops); value = { tour, wayOut: track(tour.end, [exit]) }; old = fresh; }
    return value;
  };
}
const lastTarget = (r: Route, to: Candidate[]): Place => ({ ...state.target!, points: [{ point: to[r.target].place, verified: to[r.target].verified }] });
const planLegs = cachedLegs(), remainingLegs = cachedLegs();

/** Preview of the whole tour: track on the map, walking time, length and whether the opening hours suffice. */
function showPlan(plan: NonNullable<ReturnType<typeof tourPlan>>, fitAll: boolean) {
  // After a reload no start has been chosen yet.
  if (!state.start) { state.start = entrance; provisional = true; $('start').querySelector('span')!.textContent = state.start.name; $('start').classList.remove('empty'); }
  const { start } = state, searches = start === 'gps' && !position;
  const { tour, wayOut } = planLegs(start, assignViewpoints(start, plan.stops, plan.times)), present = plan.stops.length - tour.missing.length - (plan.toExit ? 1 : 0);
  planOptions.show();
  $('plan-start').textContent = t('ab {0}', start === 'gps' ? t('Mein Standort') : start.name);
  $('plan-go').onclick = plan.go;
  $('plan-close').onclick = plan.closePanel;
  const content: HTMLElement[] = [];
  if (searches) content.push(paragraph('head', t('Meine Tour')), paragraph('hint', t('Standort wird gesucht …')));
  else {
    const min = walkMinutes(tour.metres, WALKING_SPEED_KMH), exitMin = walkMinutes(wayOut.metres, WALKING_SPEED_KMH);
    const km = tour.metres < 1000 ? metresText(tour.metres) : `${(tour.metres / 1000).toLocaleString(isEnglish ? 'en' : 'de', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
    content.push(paragraph('head', `${durationText(min)} · ${km}`));
    content.push(paragraph('hint', [
      plan.toExit ? t('Nur Gehzeit, bis zum Ausgang') : t('Nur Gehzeit, dazu {0} Min. zum Ausgang', exitMin), tour.stairways ? t('Treppen') : '',
    ].filter(Boolean).join(' · ')));
    if (tour.missing.length) content.push(paragraph('warning', t('Kein Weg bekannt zu: {0}.', tour.missing.map((o) => o.name).join(', '))));
    content.push(...noticesAt(plan.stops).map((x) => paragraph('hint', x)));
    plan.compute(tour.legs.map((m) => m / (WALKING_SPEED_KMH * 1000 / 60)));
    if (present && planOptions.withSessions()) content.push(...planText(exitMin).map((x) => paragraph(x.warns ? 'warning' : 'hint', x.text)));
    else if (present) { const z = tourTime(min + exitMin, present); content.push(paragraph(z.warns ? 'warning' : 'hint', z.text)); }
  }
  const box = $('plan-text'), text = content.map((e) => e.className + e.textContent).join('|');
  if (box.dataset.text !== text) { box.dataset.text = text; box.replaceChildren(...content); }
  mapView?.show(tour.geometry, start === 'gps' ? null : tour.begin, null, tour.connectors);
  if (fitAll && tour.geometry.length) { setFollow(false); mapView?.fitView([...tour.geometry, ...tour.connectors.flat()]); }
}

function paragraph(className: string, text: string) {
  const p = document.createElement('p');
  p.className = className;
  p.textContent = text;
  return p;
}
const metresText = (m: number) => `${m < 100 ? Math.round(m) : Math.round(m / 10) * 10} m`;

function rerender(fitAll = true) {
  const { start, target } = state;
  for (const [side, w, empty] of [['start', start, t('Tier oder Standort wählen')], ['target', target, t('Tier oder Ort wählen')]] as const) {
    const s = $(side).querySelector('span')!;
    s.textContent = w === 'gps' ? t('Mein Standort') : w?.name ?? empty;
    $(side).classList.toggle('empty', !w);
  }
  $<HTMLButtonElement>('swap').disabled = start === 'gps' || (!start && !target);

  const m = $('notice');
  m.hidden = !(start === 'gps' || asked || (away && target)) || !gpsMessage || gpsMessage === dismissed;
  if (m.firstElementChild!.textContent !== gpsMessage) m.firstElementChild!.textContent = gpsMessage;

  const box = $('result');
  const tour = tourBar(target);
  // On a tour the whole rest counts, not the nearest viewpoint. Recalculated from every position.
  const fixed = tour?.present && start ? assignViewpoints(start, [target!, ...tourRemaining()], tourTimes()) : null;
  const from = snaps(start), to = snaps(fixed?.[0] ?? target);
  const content: HTMLElement[] = [];
  const route = start && target ? findRoute(graph, from.map((k) => k.snap), to.map((k) => k.snap), options()) : null;

  const plan = target ? null : tourPlan();
  $('plan').hidden = !plan;
  $('compact').hidden = !!plan;
  // While underway only warn if it is not feasible even without looking around.
  let tooLate = '';
  if (route && tour?.present) {
    const { tour: rest, wayOut } = remainingLegs(lastTarget(route, to), fixed!.slice(1));
    const z = tourTime(walkMinutes(route.metres + rest.metres + wayOut.metres, WALKING_SPEED_KMH), tourRemaining().length + 1);
    if (z.isOpen && !z.feasible) tooLate = z.closed;
  }

  if (plan) showPlan(plan, fitAll);
  else if (route) {
    const [s, z] = [from[route.start], to[route.target]];
    if (route.metres < 5) content.push(paragraph('large', t('Du bist schon da')));
    else {
      const p = paragraph('large', t('{0} Min.', walkMinutes(route.metres, WALKING_SPEED_KMH)));
      const track = document.createElement('span');
      track.textContent = metresText(route.metres);
      p.append(' ', track);
      content.push(p);
    }
    const hints = [
      tooLate ? t('Der ganze Rest der Tour ist bis {0} Uhr nicht mehr zu schaffen.', tooLate) : '',
      ...noticesAt([target!]), sessionsAt(target!), route.stairways ? t('Route führt über Treppen.') : '',
      state.stepFree && route.rough >= 5 ? t('Davon etwa {0} m auf unebenem Belag.', Math.round(route.rough)) : '',
      state.stepFree && route.unknown >= 10 ? t('Auf {0} m ist der Belag nicht bekannt.', Math.round(route.unknown)) : '',
      state.stepFree ? t('Steigungen sind nicht erfasst.') : '',
      state.stepFree && target!.kind === 'wc' && target!.id !== NEAREST_WC && !target!.wheelchair ? t('Im Zooplan nicht als rollstuhlgerecht gekennzeichnet.') : '',
      target!.hint, z.verified || target!.approximate ? '' : t('Der Sichtpunkt ist geschätzt und noch nicht vor Ort geprüft.'),
    ].filter(Boolean);
    if (hints.length) content.push(paragraph('hint', hints.join(' ')));
    const connectors = [s, z].filter((k) => haversine(k.place, k.snap.point) > 2).map((k): [Point, Point] => [k.place, k.snap.point]);
    mapView?.show(route.geometry, start === 'gps' ? null : s.place, z.place, connectors, target!.id);
    if (fitAll) { setFollow(false); mapView?.fitView([...route.geometry, s.place, z.place]); }
    last = { route, target: target!, begin: s.place, end: { point: z.place, verified: z.verified } };
    if (route.metres >= 5) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'directions'; b.textContent = t('Weg als Text');
      b.onclick = () => { if (last) showDirections(last.route, last.target); };
      content[0].append(' ', b);
    }
  } else {
    if (start && target && from.length + (start === 'gps' ? 0 : 1) > 0) {
      content.push(paragraph('large', t('Keine Route gefunden')));
      content.push(paragraph('hint', t(state.stepFree ? 'Für Rollstuhl und Kinderwagen ist kein Weg zu diesem Ziel bekannt.' : 'Zwischen diesen Punkten ist kein offener Weg bekannt.')));
    } else if (start === 'gps' && position && !from.length) {
      content.push(paragraph('hint', t('In deiner Nähe ist kein Weg bekannt. Bitte wähle den Start von Hand.')));
    }
    const p = start !== 'gps' && start?.points.length === 1 ? start.points[0].point : null;
    mapView?.show(null, p, target?.points.length === 1 ? target.points[0].point : null);
  }
  // Only replace on change, otherwise the screen reader reads out every GPS report.
  const text = content.map((e) => e.textContent).join('|');
  if (box.dataset.text !== text) { box.dataset.text = text; box.replaceChildren(...content); }

  $('tour').hidden = !tour;
  if (tour) { $('tour').firstElementChild!.replaceChildren(tour.image, tour.text); $('tour-next').textContent = tour.button; $('tour-next').onclick = tour.next; }
  showCompact(route, tour, tooLate);
  if (shown) fillCard(shown);
  mapView?.showSigns('tour', tourSigns());
  showSessionSigns();
  refreshList();
  if (target === null && !latest && me) leaveFirstPerson();
  $('perspective').hidden = !me && !route && !latest;
  alignFirstPerson();
  saveSnapshot();
}

// ---------- Panel ----------
/** On a phone only one line is visible. Everything else folds out over the map. */
function togglePanel(open: boolean) {
  if (document.body.classList.contains('open') === open) return;
  const inside = $('details').contains(document.activeElement);
  document.body.classList.toggle('open', open);
  for (const id of ['panel-open', 'summary-toggle']) $(id).setAttribute('aria-expanded', String(open));
  resetSheet();
  if (open) { $('details').scrollTop = 0; $('panel-close').focus(); }
  else if (inside) $($('summary').hidden ? 'panel-open' : 'summary-toggle').focus();
}
const wide = matchMedia('(min-width: 800px) and (min-height: 500px)');
const resetSheet = startSheet({
  panel: $('panel'), line: $('compact'), sheet: $('details'), card: $('card'),
  isWide: () => wide.matches, isOpen: () => document.body.classList.contains('open'), setOpen: togglePanel,
  closeCard: () => showCard(null), expandCard: () => { if (!$('card-info').hidden) $('card-info').click(); },
});

// ---------- Card of a place ----------
/** Tapping only shows what is there. The route begins with the button on the card. */
function showCard(o: Place | null) {
  if (!o && !shown) return;
  shown = o;
  document.body.classList.toggle('previewing', !!o);
  $('card').hidden = !o;
  if (o) { togglePanel(false); fillCard(o); }
  mapView?.showCard(o);
}
function fillCard(o: Place) {
  const near = snaps(o).length > 0, from = state.start === 'gps' ? (position ? t('Mein Standort') : null) : state.start?.name ?? null;
  const r = near && from ? pathBetween(state.start, o) : null, bookmark = $('card-tour');
  const set = (id: string, text: string) => { if ($(id).textContent !== text) $(id).textContent = text; };
  if ($('card-image').dataset.id !== o.id) { $('card-image').dataset.id = o.id; $('card-image').replaceChildren(badge(o)); }
  set('card-name', o.name);
  set('card-text', !near ? t('Hier ist kein Weg in der Nähe.') : [r ? t('{0} Min. ab {1}', walkMinutes(r.metres, WALKING_SPEED_KMH), from!) : '', o.id === PIN || GATES.includes(o.id) ? '' : t(o.zone)].filter(Boolean).join(' · '));
  set('card-sessions', [...noticesAt([o]), sessionsAt(o)].filter(Boolean).join(' '));
  $<HTMLButtonElement>('card-route').disabled = !near;
  $('card-start').hidden = o.id !== PIN || !near;
  $('card-info').hidden = !hasInfo(o);
  bookmark.hidden = o.id === PIN || !!(o.kind && o.kind !== 'attraction') || o.zone === 'Eingang und Ausgang';
  set('card-tour', isWanted(o.id) ? t('✓ In der Tour') : t('Zur Tour'));
  bookmark.setAttribute('aria-pressed', String(isWanted(o.id)));
}
$('card-close').addEventListener('click', () => showCard(null));
$('card-info').addEventListener('click', () => { if (shown) showInfo(shown); });
$('card-tour').addEventListener('click', () => { if (shown) { toggleWanted(shown.id); fillCard(shown); } });
$('card-start').addEventListener('click', () => { if (shown) choose('start', shown); });
$('card-route').addEventListener('click', () => {
  if (!shown) return;
  // Without a start it begins where one stands.
  if (!state.start) { state.start = 'gps'; if (!position) startGps(); }
  choose('target', shown);
});
/** The line below the map: search or, with a target, walking time and next step. */
function showCompact(route: Route | null, tour: ReturnType<typeof tourBar>, tooLate: string) {
  const { start, target, stepFree } = state, taken = !!target || !!tour;
  for (const id of ['where-to', 'tour-shortcut', 'panel-open']) $(id).hidden = taken;
  $('summary').hidden = !taken;
  $('clear-target').hidden = !target || !!tour?.present;
  const go = $('go');
  // Tour after a reload, still without a start: first offer the path to the current stop.
  const step = tour && (start || !tour.present) ? tour : null;
  go.hidden = !step && (!target || !!route || !!start);
  if (step) { go.textContent = step.button; go.onclick = step.next; }
  else { go.textContent = t('Route ab hier'); go.onclick = () => choose('start', 'gps'); }
  if (!taken) return;
  const large = !target ? t('Meine Tour') : route ? (route.metres < 5 ? t('Du bist schon da') : `${t('{0} Min.', walkMinutes(route.metres, WALKING_SPEED_KMH))} · ${metresText(route.metres)}`)
    : start && (start !== 'gps' || position) ? t('Keine Route gefunden') : target.name;
  // Surprises along the way are shown here too. Everything else in the unfolded panel.
  const warning = !route ? '' : tooLate ? t('Tour bis {0} Uhr nicht zu schaffen', tooLate) : route.stairways ? t('Treppen') : stepFree && (route.rough >= 5 || route.unknown >= 10) ? t('Belag beachten')
    : stepFree && target!.kind === 'wc' && target!.id !== NEAREST_WC && !target!.wheelchair ? t('nicht rollstuhlgerecht') : '';
  // A planned session can still be joined as long as it has not been running for more than a quarter of an hour.
  const clock = zooMinutes(new Date(Date.now())) + (route ? walkMinutes(route.metres, WALKING_SPEED_KMH) : 0);
  const late = tour?.present && tour.session !== null && clock > tour.session && clock <= tour.session + 15 ? t('Termin hat dann schon begonnen') : '';
  const name = tour && (tour.present || !target) ? tour.short : large === target?.name ? t(start ? 'Standort wird gesucht …' : 'Start fehlt noch') : target!.name;
  const small = [warning, name, late].filter(Boolean).join(' · ');
  const info = hasInfo(target), button = $('summary-toggle'), animal = $('animal-info'), text = `${large}|${small}|${target?.id}|${info}`;
  if (button.dataset.text === text) return;
  button.dataset.text = text;
  const s = document.createElement('span'), b = document.createElement('b'), k = document.createElement('small');
  b.textContent = large; k.textContent = small;
  s.append(b, ' ', k);
  const image = target ? badge(target) : tour!.image.cloneNode(true);
  // With a profile the animal image is a button of its own, so it needs no extra room.
  animal.hidden = !info;
  animal.replaceChildren(...(info ? [image] : []));
  if (info) animal.setAttribute('aria-label', t('Infos zu {0}', target!.name));
  button.replaceChildren(...(info ? [] : [image]), s);
}

let sessionSigns: Sign[] = [];
/** In the preview of a tour the sessions would cover its track. */
const showSessionSigns = () => mapView?.showSigns('sessions', $('plan').hidden ? sessionSigns : []);
/** Keeper talks and feedings relative to the current time, on the map and in the line above it. */
function showSessions() {
  const { top, below, signs } = sessionStatus(), [b, s] = $('now').children;
  b.textContent = top; s.textContent = below;
  sessionSigns = signs;
  showSessionSigns();
  refreshList();
}

// ---------- Position ----------
function stopGps() {
  if (gpsTimer !== null) navigator.geolocation.clearWatch(gpsTimer);
  gpsTimer = null; position = null; exact = false; latest = null; gpsMessage = ''; dismissed = '';
  mapView?.showPosition(null);
}
function setFollow(on: boolean) {
  follow = on;
  $('me').setAttribute('aria-pressed', String(on));
  saveSnapshot();
}
function startGps() {
  stopGps();
  if (!('geolocation' in navigator) || !isSecureContext) {
    gpsMessage = t('Dieser Browser gibt hier keinen Standort frei. Bitte wähle den Start von Hand.');
    return;
  }
  gpsMessage = t('Standort wird gesucht …');
  gpsTimer = navigator.geolocation.watchPosition((g) => {
    const fresh: Position = { point: [g.coords.longitude, g.coords.latitude], accuracy: g.coords.accuracy };
    let verdict = assess(fresh, mapData.boundary, GPS_MAX_ERROR_M, AWAY_M);
    const distance = distanceToZoo(fresh.point, mapData.boundary);
    // Beside the zoo without a way in, such as behind the turnstile of the exit: no use as a start either.
    if (verdict === 'good' && distance && !hasWayIn(fresh.point)) verdict = 'outside';
    exact = verdict === 'good';
    // Only the first usable position may change the view, not every further report.
    const previous = latest, first = exact && (!position || provisional);
    latest = verdict === 'outside' ? null : fresh.point;
    mapView?.showPosition(latest && fresh);
    if (exact && me && lastPoint) turnWithWalking(lastPoint, fresh.point);
    if (exact) lastPoint = fresh.point;
    if (verdict === 'good') { position = fresh; away = false; gpsMessage = ''; dismissed = ''; if (!state.start || provisional) { state.start = 'gps'; provisional = false; } if (first && state.start === 'gps') reorder(); }
    else if (verdict === 'outside') position = null;
    // Whoever prepares the visit at home wants to know the way from the entrance. A start chosen by hand stays.
    const standIn = !position && (verdict === 'outside' || distance > AWAY_M) && (!state.start || state.start === 'gps');
    if (standIn) { state.start = entrance; provisional = away = true; reorder(); }
    if (verdict === 'outside') gpsMessage = t(away ? 'Du bist gerade nicht im Zoo. Die Route beginnt am Eingang.' : 'Du bist gerade nicht im Zoo.');
    else if (verdict === 'inaccurate') {
      gpsMessage = t('Dein Standort ist nur auf {0} m genau.', Math.round(fresh.accuracy)) + ' ' +
        (position ? t('Die Route beginnt am letzten genauen Standort.') : away ? t('Bis dahin beginnt die Route am Eingang.') : t('Warte kurz im Freien oder wähle den Start von Hand.'));
    }
    if (verdict === 'outside') setFollow(false);
    const following = follow;
    rerender((standIn || (first && state.start === 'gps')) && !following && !keepView);
    if (exact) keepView = false;
    if (following && latest) mapView?.centreOn(latest, !previous);
  }, (f) => {
    exact = false;
    if (f.code === f.PERMISSION_DENIED) {
      setFollow(false);
      stopGps();
      gpsMessage = t('Der Zugriff auf den Standort ist nicht erlaubt. Du kannst ihn in den Browser-Einstellungen freigeben oder den Start von Hand wählen.');
    } else if (!away) {
      gpsMessage = position ? t('Kein neuer Standort. Die Route beginnt am letzten genauen Standort.') : t('Dein Standort lässt sich gerade nicht bestimmen. Bitte wähle den Start von Hand.');
    }
    rerender(false);
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
}

const hasWayIn = (p: Point) => { const s = snapPosition(p); return !!s && !!findRoute(graph, [s], snaps(entrance).map((k) => k.snap), options()); };

function choose(side: Side, w: Choice) {
  showCard(null);
  if (side === 'start') {
    provisional = away = false;
    // The dot on the map stays even with a start chosen by hand.
    if (w !== 'gps') asked = false; else if (!position) startGps(); else dismissed = '';
    state.start = w;
    if (w !== 'gps' || position) reorder();
  } else state.target = w as Place;
  rerender();
  if (state.start && state.target) togglePanel(false);
}

// ---------- State for today ----------
const previousState = loadSaved().snapshot;
let moved = !!previousState?.view; // viewport chosen by the user
let keepView = !!previousState?.view;
let savedSnapshot = '', ready = false;
/** If the operating system discards the app, it continues exactly here. While the map follows the position, the viewport is left out: it would be the position. */
function saveSnapshot() {
  // If the app keeps running overnight, it must not save yesterday's state as today's.
  if (!ready || isExpired()) return;
  // Standing in for the position, the entrance is not a choice of one's own.
  const start = away ? 'gps' : state.start, { target } = state, byHand = start !== 'gps' ? start : null;
  const something = target || byHand || groups.size || moved || follow || tourPlan() || tourBar(null);
  const snapshot: Snapshot | undefined = !something ? undefined : {
    ...(start ? { start: start === 'gps' ? 'gps' : start.id } : {}), ...(byHand && (provisional || byHand.id === PIN) && byHand.points.length === 1 ? { startPoint: byHand.points[0].point } : {}), ...(provisional && !away ? { provisional } : {}),
    ...(target ? { target: target.id, ...(target.id === PIN ? { targetPoint: target.points[0].point } : {}) } : {}), ...(groups.size ? { groups: [...groups] } : {}), ...(follow ? { follow } : mapView && !me ? { view: mapView.view() } : {}),
  };
  const fresh = JSON.stringify(snapshot) ?? '';
  if (fresh === savedSnapshot) return;
  savedSnapshot = fresh;
  saveState({ snapshot });
}
// A page that has been left lives on briefly and would otherwise overwrite the storage of the new one.
addEventListener('pagehide', () => { ready = false; });
addEventListener('pageshow', (e) => { if (e.persisted) ready = true; });
function restore() {
  if (isExpired()) saveState({});
  ready = true;
  const s = previousState, place = (id?: string) => places.find((o) => o.id === id && o.points.length) ?? null;
  if (!s) return;
  const from = place(s.start);
  state.start = s.start === 'gps' ? 'gps' : s.start === PIN && s.startPoint ? makePin(s.startPoint) : from && s.startPoint ? { ...from, points: [from.points.find((p) => p.point.join() === s.startPoint!.join()) ?? { point: s.startPoint, verified: false }] } : from;
  state.target = s.target === PIN && s.targetPoint ? makePin(s.targetPoint) : place(s.target);
  provisional = !!s.provisional;
  for (const g of s.groups ?? []) document.querySelector<HTMLButtonElement>(`#groups [data-group="${CSS.escape(g)}"]`)?.click();
  if (s.follow) { asked = true; setFollow(true); }
}
$('start-over').addEventListener('click', () => { ready = false; saveState({ snapshot: undefined, tour: undefined, wishlist: [], seen: [] }); location.reload(); });

// ---------- First-person view ----------
let me = false, stopAttitude = () => {}, compassWorks = false, awake: { release(): Promise<void> } | null = null;
let lastPoint: Point | null = null;
const course = (a: Point, b: Point) => rounded(Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI);
/** Where the route leads within the next metres, as a substitute for the compass. */
function pathDirection(): number | null {
  if (!last || !state.target) return null;
  const g = last.route.geometry, end = g.find((p) => haversine(g[0], p) > 12) ?? g.at(-1);
  return end && end !== g[0] ? course(g[0], end) : null;
}
/** Without a compass and without a route the walking direction counts. */
function turnWithWalking(from: Point, to: Point) { if (!compassWorks && pathDirection() === null && haversine(from, to) > 4) mapView?.alignMap({ direction: course(from, to) }); }
const mePoint = () => latest ?? (state.target ? last?.begin ?? null : null);
function alignFirstPerson() {
  if (!me) return;
  const point = mePoint(), r = compassWorks ? null : pathDirection();
  if (!point) { leaveFirstPerson(); return; }
  mapView?.alignMap({ point, ...(r === null ? {} : { direction: r }) });
  const text = [latest ? '' : t('Kein Standort: Blick vom Start der Route.'), compassWorks ? '' : t('Kein Kompass: Die Karte dreht sich mit der Route.')].filter(Boolean).join(' ');
  if ($('first-person-hint').textContent !== text) $('first-person-hint').textContent = text;
  $('first-person-hint').hidden = !text || !compassChecked;
}
let compassChecked = false;
async function keepAwake() {
  try { awake = await (navigator as { wakeLock?: { request(kind: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { awake = null; }
}
function leaveFirstPerson() {
  me = false; stopAttitude(); stopAttitude = () => {};
  mapView?.leaveFirstPerson();
  document.body.classList.remove('first-person', 'moved');
  $('perspective').setAttribute('aria-pressed', 'false');
  $('first-person-hint').hidden = true;
  void awake?.release().catch(() => {}); awake = null;
}
async function togglePerspective() {
  // Whoever follows the position keeps doing so on the flat map.
  if (me) { leaveFirstPerson(); rerender(!follow); if (follow && latest) mapView?.centreOn(latest, true); return; }
  // Before anything else: iOS demands the question right after the tap.
  const allowed = await requestSensors();
  const point = mePoint();
  if (!mapView || !point) return;
  me = true; compassWorks = false; compassChecked = false;
  togglePanel(false);
  document.body.classList.add('first-person');
  $('perspective').setAttribute('aria-pressed', 'true');
  await mapView.startFirstPerson(point, pathDirection() ?? 0);
  if (!me) return;
  let r0: number | null = null;
  if (allowed) stopAttitude = watchAttitude((direction, tilt) => {
    if (direction !== null) { if (!compassWorks) { compassWorks = true; alignFirstPerson(); } if (r0 === null || Math.abs(rotation(r0, direction)) > 1) r0 = direction; }
    mapView?.alignMap({ tilt: mapPitch(tilt), ...(r0 === null ? {} : { direction: r0 }) });
  });
  setTimeout(() => { compassChecked = true; alignFirstPerson(); }, 1500);
  if (gpsTimer === null) startGps();
  void keepAwake();
}
$('perspective').addEventListener('click', () => void togglePerspective());

// ---------- Search ----------
const dialog = $<HTMLDialogElement>('search'), input = $<HTMLInputElement>('search-input');
let side: Side = 'start', pick = (w: Choice) => choose(side, w);

/** only: selection after a tap on an enclosure with several animals. */
function showHits(only?: Place[]) {
  const row = (name: string, extra: string, w: Choice, disabled = false) => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button';
    b.disabled = disabled;
    const s = document.createElement('span'), k = document.createElement('small');
    s.textContent = name; k.textContent = extra;
    const z = document.createElement('i');
    z.setAttribute('aria-hidden', 'true');
    if (w && w !== 'gps') { z.dataset.icon = w.icon ?? ICONS[w.id] ?? ''; z.style.setProperty('--zone', badgeColor(w.id, w.zone)); if (IMAGES[w.id]) { z.dataset.image = ''; z.style.setProperty('--image', `url("${IMAGES[w.id]}")`); } }
    b.append(z, s, k);
    b.onclick = () => { dialog.close(); pick(w); };
    li.append(b);
    return li;
  };
  const rows = (os: Place[], withZone: boolean) =>
    os.map((o) => row(o.name, !o.points.length ? t('Standort fehlt noch') : withZone ? t(o.zone) : '', o, !o.points.length));
  const empty = !input.value.trim() && !only;
  const hits = only ?? search(places, input.value).filter((o) => side === 'target' || o.id !== NEAREST_WC);
  // Minor species without a target of their own lead to their house. If it is unknown, the profile opens.
  const small = empty || only || side === 'start' ? [] : search(minorSpecies(), input.value).filter((a) => !hits.some((o) => o.name === a.name)).slice(0, 30).map((a) => {
    const o = places.find((x) => x.id === a.target);
    const li = row(a.name, whereText(a), o ?? null);
    if (!o) li.querySelector('button')!.onclick = () => { dialog.close(); showSpecies(a); };
    return li;
  });
  // Grouped by themed zone without input, otherwise by quality of the hit.
  const list = !empty ? [...rows(hits, true), ...small] : Object.entries(ZONES).flatMap(([zone, { strong }]) => {
    const head = document.createElement('li'), h = document.createElement('h3');
    head.className = 'zone';
    head.style.setProperty('--zone', strong);
    h.textContent = t(zone);
    head.append(h);
    return [head, ...rows(hits.filter((o) => o.zone === zone), false)];
  });
  if (side === 'start' && empty) {
    const gps = row(t('Mein Standort'), t('per GPS'), 'gps');
    gps.className = 'gps';
    list.unshift(gps);
  }
  if (!list.length) { const li = document.createElement('li'); li.className = 'no-hits'; li.textContent = t('Nichts mit diesem Namen gefunden.'); list.push(li); }
  $('hits').replaceChildren(...list);
  $('hits').scrollTop = 0;
}
function openSearch(s: Side, only?: Place[]) {
  side = s;
  pick = only ? (w) => showCard(w as Place) : (w) => choose(s, w);
  $('search-title').textContent = s === 'start' ? t('Wo startest du?') : t('Wohin möchtest du?');
  input.value = '';
  showHits(only);
  dialog.showModal();
  // With a short selection the keyboard would only be in the way.
  if (only) $('hits').querySelector('button')?.focus(); else input.focus();
}
// iOS does not shrink the page when the keyboard opens. The search field should stay above it.
const view = window.visualViewport;
const fitSearch = () => {
  if (!view) return;
  dialog.style.setProperty('--height', `${view.height}px`);
  dialog.style.setProperty('--top', `${view.offsetTop}px`);
};
view?.addEventListener('resize', fitSearch);
view?.addEventListener('scroll', fitSearch);
fitSearch();

input.addEventListener('input', () => showHits());
$('search-form').addEventListener('submit', (e) => { e.preventDefault(); if (input.value.trim()) $('hits').querySelector<HTMLButtonElement>('button:not(:disabled)')?.click(); });
$('search-close').addEventListener('click', () => dialog.close());
$('start').addEventListener('click', () => openSearch('start'));
$('target').addEventListener('click', () => openSearch('target'));
$('pick-start').addEventListener('click', () => openSearch('start'));
$('swap').addEventListener('click', () => {
  if (state.start === 'gps') return;
  [state.start, state.target] = [state.target, state.start];
  provisional = away = false;
  rerender();
});
const checkbox = (id: string, on: boolean, act: (on: boolean) => void) => {
  const e = $<HTMLInputElement>(id);
  e.checked = on;
  e.addEventListener('change', () => act(e.checked));
};
checkbox('step-free', state.stepFree, (on) => { state.stepFree = on; saveState({ stepFree: on }); showGroups(); rerender(); });
let contrast = loadSaved().contrast ?? matchMedia('(prefers-contrast: more)').matches;
const setContrast = () => { document.documentElement.classList.toggle('contrast', contrast); void mapView?.setContrast(contrast); };
checkbox('contrast', contrast, (on) => { contrast = on; saveState({ contrast: on }); setContrast(); });
setContrast();
$('language').textContent = isEnglish ? 'Deutsch' : 'English';
$('language').lang = isEnglish ? 'de' : 'en';
$('language').addEventListener('click', () => { saveState({ language: isEnglish ? 'de' : 'en' }); location.reload(); });
const groups = new Set<string>();
/** With a wheelchair the lifts are always visible. */
const showGroups = () => void mapView?.showGroups(new Set([...groups, ...(state.stepFree ? ['lift'] : [])]));
for (const b of document.querySelectorAll<HTMLButtonElement>('#groups button')) b.addEventListener('click', () => {
  const g = b.dataset.group!, on = !groups.delete(g);
  if (on) groups.add(g);
  saveSnapshot();
  b.setAttribute('aria-pressed', String(on));
  showGroups();
});
$('compass').addEventListener('click', () => mapView?.north());
$('overview').addEventListener('click', () => { setFollow(false); mapView?.fitView([]); });
$('plan-start').addEventListener('click', () => openSearch('start'));
$('where-to').addEventListener('click', () => openSearch('target'));
$('clear-target').addEventListener('click', () => { state.target = null; rerender(); $($('summary').hidden ? 'where-to' : 'summary-toggle').focus(); });
for (const id of ['panel-open', 'summary-toggle']) $(id).addEventListener('click', () => togglePanel(true));
$('panel-close').addEventListener('click', () => togglePanel(false));
$('map').addEventListener('click', () => togglePanel(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { togglePanel(false); showCard(null); } });
$('notice-close').addEventListener('click', () => { dismissed = gpsMessage; rerender(false); });
$('me').addEventListener('click', () => {
  // In the 3D view after moving the map by hand: back to one's own position, which needs no GPS there.
  if (me && mapView?.resume()) { document.body.classList.remove('moved'); return; }
  // The second tap looks ahead from one's own position, the third is the 3D button right beside it.
  if (follow && latest) { void togglePerspective(); return; }
  asked = true;
  setFollow(true);
  if (latest) mapView?.centreOn(latest, true);
  else { startGps(); if (gpsTimer === null) setFollow(false); }
  dismissed = '';
  rerender(false);
});
$('info-open').addEventListener('click', () => $<HTMLDialogElement>('info').showModal());
$('as-of').textContent = asOf;
$('animal-info').addEventListener('click', () => { if (state.target) showInfo(state.target); });
$('encyclopedia-open').addEventListener('click', () => showEncyclopedia());

function tapMap(ids: string[]) {
  const choice = places.filter((o) => ids.includes(o.id) && o.points.length);
  if (choice.length > 1) openSearch('target', choice); else showCard(choice[0] ?? null);
}

startLists({
  fromStart: (o) => pathBetween(state.start, o), network: (o) => network(state.start, o),
  startName: () => (state.start === 'gps' ? (position ? t('Mein Standort') : null) : state.start?.name ?? null),
  needsStart: () => { if (!state.start) choose('start', 'gps'); },
  chooseTarget: (o) => choose('target', o),
  showPlace: (o) => showCard(o),
  // Whoever walks with GPS keeps it.
  startsAt: (o) => { if (state.start !== 'gps' || !position) { choose('start', o); provisional = true; } },
  showPlan: () => { showCard(null); state.target = null; togglePanel(false); rerender(); if (!$('plan').hidden) $('plan-go').focus(); },
  startsHere: () => {
    if (exact) { state.start = 'gps'; provisional = false; return; }
    const o = state.target!;
    state.start = last?.target === o ? { ...o, points: [last.end] } : o;
    provisional = true;
    if (gpsTimer === null) startGps();
  },
  rerender: () => rerender(false),
});
restore();
void loadSpecies().then(() => rerender(false));
rerender(false);
showSessions();
// The time also affects whether a planned tour is still feasible.
setInterval(() => { showSessions(); if (!$('plan').hidden) rerender(false); }, 10_000);
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (isExpired()) { ready = false; location.reload(); return; } showSessions(); if (me) void keepAwake(); });
// The map is large and needs WebGL. Search and track work without it.
import('./map.ts').then(({ MapHandle }) => {
  mapView = new MapHandle($('map'), tapMap, (p) => showCard(makePin(p)), (byHand, whole) => { if (byHand) { moved = true; setFollow(false); if (me) document.body.classList.add('moved'); } $('overview').hidden = whole; saveSnapshot(); });
  rerender(!previousState?.view);
  if (previousState?.view) mapView.setView(previousState.view);
  if (groups.size || state.stepFree) showGroups();
  if (contrast) setContrast();
  showSessions();
  // Dev server only: correct places by dragging. The build drops this branch.
  if (import.meta.env.DEV) { const { map } = mapView; map.once('load', () => void import('./editing.ts').then((m) => m.startEditing(map))); }
})
  .catch((f: unknown) => { console.error(f); $('map-error').hidden = false; });
// Only those who have already granted the position see it at once. Otherwise the button asks first.
void navigator.permissions?.query({ name: 'geolocation' }).then((p) => { if (p.state === 'granted' && gpsTimer === null) startGps(); }, () => {});
if (state.start === 'gps' || follow) startGps();
// After the keyboard or switching apps some phones report an outdated height or leave the page shifted or
// enlarged. The lower bar would then lie outside the screen.
const mainElement = document.querySelector('main')!, viewportMeta = document.querySelector<HTMLMetaElement>('meta[name=viewport]')!, normalView = viewportMeta.content;
function keepBarInView() {
  if (document.querySelector('dialog[open]')) return;
  if (scrollY || scrollX) scrollTo(0, 0);
  if (!view) return;
  if (view.scale > 1.01) {
    viewportMeta.content = `${normalView}, maximum-scale=1`;
    setTimeout(() => { viewportMeta.content = normalView; }, 300);
    return;
  }
  mainElement.style.bottom = '0px';
  const missing = mainElement.getBoundingClientRect().bottom - (view.offsetTop + view.height);
  mainElement.style.bottom = `${missing > 1 ? missing : 0}px`;
}
const checkBar = () => { keepBarInView(); for (const ms of [150, 600]) setTimeout(keepBarInView, ms); };
for (const e of ['resize', 'scroll']) view?.addEventListener(e, keepBarInView);
for (const e of ['resize', 'orientationchange', 'pageshow', 'focus']) addEventListener(e, checkBar);
document.addEventListener('visibilitychange', checkBar);
for (const d of document.querySelectorAll('dialog')) d.addEventListener('close', checkBar);
checkBar();
startOffline($('update'), $<HTMLButtonElement>('update-load'));
