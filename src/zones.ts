/** Colours per themed zone: `light` for areas, `strong` for borders, badges and headings. */
export const ZONES: Record<string, { light: string; strong: string }> = {
  'Eingang und Ausgang': { light: '#efe3c8', strong: '#4a3a28' },
  'Gründer-Garten': { light: '#dcc09a', strong: '#6f4320' },
  Asien: { light: '#f2b9a0', strong: '#b3261e' },
  Pongoland: { light: '#b4d49b', strong: '#1f6b34' },
  Afrika: { light: '#f3d07f', strong: '#8f5f00' },
  Südamerika: { light: '#f8bd8c', strong: '#b84a08' },
  Gondwanaland: { light: '#d6db7a', strong: '#626b00' },
  'Essen und Trinken': { light: '#fff', strong: '#8c1d40' },
  'Toiletten (WC)': { light: '#fff', strong: '#0b4a6f' },
  Spielplätze: { light: '#fff', strong: '#6a2c91' },
  Erlebnisse: { light: '#fff', strong: '#00616b' },
  Service: { light: '#fff', strong: '#3d4450' },
};

/** Border of a badge: green for the way in, red for the way out, otherwise the colour of the zone. */
export const badgeColor = (id: string, zone: string) => ({ 'main-entrance': '#00572d', exit: '#b3261e', 'shop-exit': '#b3261e' })[id] ?? ZONES[zone].strong;

/** Kinds in data/facilities.json: zone in the list and toggle, icon on the map. */
export const KINDS: Record<string, { zone: string; icon: string }> = {
  food: { zone: 'Essen und Trinken', icon: '🍴' }, wc: { zone: 'Toiletten (WC)', icon: '🚻' },
  playground: { zone: 'Spielplätze', icon: '🛝' }, attraction: { zone: 'Erlebnisse', icon: '⭐' },
  info: { zone: 'Service', icon: 'ℹ️' }, aid: { zone: 'Service', icon: '⛑️' }, lift: { zone: 'Service', icon: '🛗' },
  shop: { zone: 'Service', icon: '🎁' }, tickets: { zone: 'Service', icon: '🎫' }, lockers: { zone: 'Service', icon: '🛅' },
  cart: { zone: 'Service', icon: '🛒' }, cartPark: { zone: 'Service', icon: '🅿️' }, photo: { zone: 'Service', icon: '📷' }, ebike: { zone: 'Service', icon: '🔌' },
};

/**
 * Icons from the emoji font of the device.
 * Animals without a fitting emoji have their own image in src/animal-images/, see images.ts.
 */
export const ICONS: Record<string, string> = {
  gondwanaland: '🌴',
  krallenaffen: '🐒', quallen: '🪼', 'fische-aquarium': '🐠', 'krokodile-reptilien-terrarium': '🐊', koala: '🐨', wellensittich: '🦜',
  lippenbaer: '🐻', rhesusaffe: '🐒', loris: '🦜', schneeleopard: '🐆', pfau: '🦚', 'asiatischer-elefant': '🐘', anoa: '🐃', pustelschwein: '🐗',
  wildpferd: '🐎', amurtiger: '🐅', amurleopard: '🐆', gorilla: '🦍', schimpanse: '🐵', bonobo: '🐵', 'orang-utan': '🦧',
  leierhirsch: '🦌', 'weitere-hirschart-waldgehege': '🦌', giraffe: '🦒', 'flamingo-afrika': '🦩', zebra: '🦓', loewe: '🦁',
  'ziegen-streichelkral-kiwara-dorf': '🐐', spitzmaulnashorn: '🦏', gepard: '🐆', husarenaffe: '🐒', lama: '🦙', 'aras-amazonien': '🦜',
  meerschweinchen: '🐹', 'chaco-pekari': '🐗', maehnenwolf: '🐺', humboldtpinguin: '🐧', pudu: '🦌', 'tiere-im-streichelkral-pongoland': '🐐',
  'kalifornischer-seeloewe': '🦭', 'ziegen-el-ranchito': '🐐', 'flamingo-suedamerika': '🦩',
  'nachtaktive-tiere-vulkanstollen': '🌙', faultier: '🦥', riesenotter: '🦦', zwergotter: '🦦', ozelot: '🐆', strahlenschildkroete: '🐢', 'braune-landschildkroete': '🐢',
  eulenkopfmeerkatze: '🐒', dianameerkatze: '🐒', zwergflusspferd: '🦛', 'sunda-gavial': '🐊', komodowaran: '🦎', 'affen-der-tropischen-affeninsel': '🐒',
};
