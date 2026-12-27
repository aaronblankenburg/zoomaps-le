/** Animal encyclopedia: profiles, species per house and the searchable list. All in the dialog, nothing on the map. */
import type { Place } from './data.ts';
import { places } from './data.ts';
import { badge, el, goTo, toggleWanted, isWanted, show, row } from './lists.ts';
import { search } from './lib/search.ts';
import { isEnglish, t } from './language.ts';
import { ZONES } from './zones.ts';

type Bilingual = [de: string, en: string];
interface Entry {
  id: string; name: string; name_en: string; scientific: string; group: string; zone: string;
  /** Where to find the species: its own enclosure or a house. Absent if the zoo only names the zone. */
  target?: string;
  /** Part of the zoo, if the exact place is missing. */
  district?: string;
  /** Page in the zoo's own animal encyclopedia. */
  zoo?: string; status?: string; text?: Bilingual;
  facts?: Partial<Record<'habitat' | 'size' | 'weight' | 'diet', Bilingual>>;
  sources: string[];
}
export interface Species extends Omit<Entry, 'name' | 'text' | 'facts'> { name: string; text: string; facts: [string, string][] }

const GROUPS: Record<string, [plural: string, icon: string]> = {
  Säugetier: ['Säugetiere', '🐾'], Vogel: ['Vögel', '🐦'], Reptil: ['Reptilien', '🦎'], Amphibie: ['Amphibien', '🐸'], Fisch: ['Fische', '🐟'], Wirbelloses: ['Wirbellose', '🐚'],
};
const STATUS: Record<string, string> = {
  LC: 'nicht gefährdet', NT: 'potenziell gefährdet', VU: 'gefährdet', EN: 'stark gefährdet', CR: 'vom Aussterben bedroht', EW: 'in der Natur ausgestorben', DD: 'zu wenig bekannt',
};
const FACTS = { habitat: 'Heimat', size: 'Größe', weight: 'Gewicht', diet: 'Nahrung' };
const language = isEnglish ? 1 : 0;
const byId = new Map(places.map((o) => [o.id, o]));

export let species: Species[] = [];
/** Loads the profiles after startup so that the map does not wait for them. */
export async function loadSpecies() {
  const { default: d } = await import('../data/species.json');
  species = (d.species as unknown as Entry[]).map((a) => ({
    ...a, name: isEnglish ? a.name_en : a.name, text: a.text?.[language] ?? '',
    facts: (Object.keys(FACTS) as (keyof typeof FACTS)[]).flatMap((k): [string, string][] => { const f = a.facts?.[k]; return f ? [[FACTS[k], f[language]]] : []; }),
  }));
}
const compare = (a: Species, b: Species) => a.name.localeCompare(b.name, 'de');
const here = (id: string) => species.filter((a) => a.target === id).sort(compare);
export const hasInfo = (o: Place | null) => !!o && !o.kind && species.some((a) => a.target === o.id);
/** Species that are not a target on the map themselves. */
export const minorSpecies = () => species.filter((a) => a.id !== a.target);
/** "Aquarium" instead of "Fische (Aquarium)". */
const houseName = (id: string) => { const { name } = byId.get(id)!; const h = name.match(/\((.+)\)$/)?.[1] ?? name; return h[0].toUpperCase() + h.slice(1); };
/** Houses and halls where many species live. Otherwise the species is found with another animal. */
const isHouse = (id: string) => !species.some((x) => x.id === id);
export const whereText = (a: Species) => (!a.target ? t('{0}, genauer Ort unbekannt', a.district ?? t(a.zone)) : a.target === a.id ? t(a.zone) : isHouse(a.target) ? houseName(a.target) : t('bei: {0}', byId.get(a.target)!.name));

const image = (a: Species) => badge({ id: a.id, zone: a.zone, icon: a.id === a.target ? undefined : GROUPS[a.group][1] });
const linkTo = (text: string, target: string) => {
  const l = el('a', '', text) as HTMLAnchorElement;
  l.href = target; l.target = '_blank'; l.rel = 'noopener';
  return l;
};
const makeButton = (className: string, text: string, act: () => void) => {
  const b = el('button', className, text) as HTMLButtonElement;
  b.type = 'button'; b.onclick = act;
  return b;
};
const rows = (l: Species[], back: () => void, extra = (_: Species) => '') => el('ul', '', ...l.map((a) => row(a, a.name, extra(a), () => showSpecies(a, back), '', image(a))));
/** Bar at the bottom as in the tour: within reach of the thumb. */
const bar = (place: Place | undefined, back?: () => void) => {
  const k: HTMLElement[] = [];
  if (back) { const b = makeButton('secondary', '‹', back); b.setAttribute('aria-label', t('Zurück')); b.title = t('Zurück'); k.push(b); }
  if (place?.points.length) {
    const bookmark = makeButton('secondary', '', () => { toggleWanted(place.id); updateButton(); });
    const updateButton = () => { const on = isWanted(place.id); bookmark.textContent = on ? t('✓ In der Tour') : t('Zur Tour'); bookmark.setAttribute('aria-pressed', String(on)); bookmark.title = t('Für die Tour merken'); };
    updateButton();
    k.push(bookmark, makeButton('primary', t('Hinführen'), () => goTo(place)));
  }
  return k.length ? [el('div', 'bottom-bar', ...k)] : [];
};

export function showSpecies(a: Species, back?: () => void) {
  const place = a.target ? byId.get(a.target) : undefined;
  // Including species that are a target of their own in the same enclosure, such as on the savanna.
  const spot = JSON.stringify(place?.points);
  const neighbours = !place ? [] : species.filter((x) => x !== a && x.target && (x.target === a.target || JSON.stringify(byId.get(x.target)!.points) === spot)).sort(compare);
  const same = () => showSpecies(a, back);
  const facts = [...a.facts, ...(a.status && STATUS[a.status] ? [['Rote Liste', t(STATUS[a.status])]] : [])];
  const withHouse = place && a.id !== a.target && isHouse(place.id);
  show(a.name, () => [
    el('div', 'profile', image(a), el('p', '', el('i', '', a.scientific), el('small', '', [t(a.group), whereText(a)].join(' · ')))),
    ...(a.text ? [el('p', 'fact', el('b', '', t('Wusstest du?')), ' ', a.text)] : []),
    ...(facts.length ? [el('dl', '', ...facts.flatMap(([k, v]) => [el('dt', '', t(k)), el('dd', '', v)]))] : []),
    // In the aquarium that would be dozens: a button leads to the list of the house instead.
    ...(withHouse ? [makeButton('secondary', t('Alle Arten: {0}', houseName(place.id)), () => showHouse(place, same))]
      : neighbours.length ? [el('h3', '', t('Wohnt auch hier')), rows(neighbours, same)] : []),
    el('p', 'hint', ...(a.zoo ? [linkTo(t('Seite des Zoos'), `https://www.zoo-leipzig.de/tier/${a.zoo}/`), ' · '] : []), `${t('Quellen')}: `,
      ...a.sources.flatMap((q, i) => [...(i ? [', '] : []), linkTo(q.includes('wikidata') ? 'Wikidata' : q.includes('wikipedia') ? `Wikipedia (${q.slice(8, 10)})` : new URL(q).hostname, q)])),
    ...bar(place, back),
  ], true);
}
function showHouse(o: Place, back?: () => void) {
  const l = here(o.id), me = () => showHouse(o, back);
  show(houseName(o.id), () => [
    el('p', 'hint', t('{0} Arten, die der Zoo hier nennt. Vor Ort können es mehr oder andere sein.', l.length)),
    ...Object.entries(GROUPS).flatMap(([g, [plural]]) => { const x = l.filter((a) => a.group === g); return x.length ? [el('h3', '', t(plural)), rows(x, me)] : []; }),
    ...bar(o, back),
  ], true);
}
/** An animal with its own profile or a house with many species. */
export function showInfo(o: Place) {
  const a = species.find((x) => x.id === o.id && x.target === o.id) ?? (here(o.id).length === 1 ? here(o.id)[0] : null);
  if (a) showSpecies(a); else showHouse(o);
}

let searchText = '', scrollPos = 0;
const openZones = new Set<string>();
export function showEncyclopedia(fresh = true) {
  if (fresh) { searchText = ''; scrollPos = 0; openZones.clear(); }
  const back = () => showEncyclopedia(false), k = document.getElementById('list-content')!;
  const list = el('div'), field = document.createElement('input');
  field.type = 'search'; field.value = searchText; field.placeholder = t('Tierart suchen'); field.setAttribute('aria-label', t('Tierart suchen')); field.autocomplete = 'off'; field.enterKeyHint = 'search';
  const keepScroll = (act: () => void) => () => { scrollPos = k.scrollTop; act(); };
  const fill = () => {
    searchText = field.value;
    const hits = searchText.trim() ? search(species, searchText) : null;
    const clickableRows = (l: Species[], extra?: (a: Species) => string) => { const u = rows(l, back, extra); for (const b of u.querySelectorAll('button')) b.onclick = keepScroll(b.onclick as () => void); return u; };
    list.replaceChildren(...(hits ? [hits.length ? clickableRows(hits, whereText) : el('p', '', t('Nichts mit diesem Namen gefunden.'))]
      : Object.keys(ZONES).flatMap((w) => {
        const l = species.filter((a) => a.zone === w).sort(compare);
        if (!l.length) return [];
        const d = el('details', '', el('summary', '', `${t(w)} (${l.length})`), clickableRows(l, (a) => (a.id === a.target ? '' : a.target ? whereText(a) : a.district ?? t(a.group)))) as HTMLDetailsElement;
        d.open = openZones.has(w);
        d.ontoggle = () => { if (d.open) openZones.add(w); else openZones.delete(w); };
        return [d];
      })));
  };
  field.oninput = fill;
  fill();
  show(t('Tierlexikon'), () => [field, list, el('p', 'hint', minorSpecies().length ? t('Die Liste folgt dem Tierlexikon des Zoos und ist nicht vollständig.') : t('Hier stehen die Tiere mit eigenem Platz auf der Karte. Im Zoo leben noch viele weitere Arten.'))], true);
  k.scrollTop = scrollPos;
}
