/** Farben je Themenwelt: `hell` für Flächen, `satt` für Ränder, Abzeichen und Überschriften. */
export const WELTEN: Record<string, { hell: string; satt: string }> = {
  'Eingang und Ausgang': { hell: '#efe3c8', satt: '#4a3a28' },
  'Gründer-Garten': { hell: '#dcc09a', satt: '#6f4320' },
  Asien: { hell: '#f2b9a0', satt: '#b3261e' },
  Pongoland: { hell: '#b4d49b', satt: '#1f6b34' },
  Afrika: { hell: '#f3d07f', satt: '#8f5f00' },
  Südamerika: { hell: '#f8bd8c', satt: '#b84a08' },
  Gondwanaland: { hell: '#d6db7a', satt: '#626b00' },
  'Essen und Trinken': { hell: '#fff', satt: '#8c1d40' },
  'Toiletten (WC)': { hell: '#fff', satt: '#0b4a6f' },
  Spielplätze: { hell: '#fff', satt: '#6a2c91' },
  Erlebnisse: { hell: '#fff', satt: '#00616b' },
  Service: { hell: '#fff', satt: '#3d4450' },
};

/** Arten in data/einrichtungen.json: Bereich in Liste und Umschalter, Zeichen auf der Karte. */
export const ARTEN: Record<string, { bereich: string; zeichen: string }> = {
  essen: { bereich: 'Essen und Trinken', zeichen: '🍴' }, wc: { bereich: 'Toiletten (WC)', zeichen: '🚻' },
  spielplatz: { bereich: 'Spielplätze', zeichen: '🛝' }, erlebnis: { bereich: 'Erlebnisse', zeichen: '⭐' },
  info: { bereich: 'Service', zeichen: 'ℹ️' }, hilfe: { bereich: 'Service', zeichen: '⛑️' }, aufzug: { bereich: 'Service', zeichen: '🛗' },
  shop: { bereich: 'Service', zeichen: '🎁' }, kasse: { bereich: 'Service', zeichen: '🎫' }, schliessfach: { bereich: 'Service', zeichen: '🛅' },
  wagen: { bereich: 'Service', zeichen: '🛒' }, wagenpark: { bereich: 'Service', zeichen: '🅿️' }, foto: { bereich: 'Service', zeichen: '📷' }, ebike: { bereich: 'Service', zeichen: '🔌' },
};

/**
 * Bildzeichen aus der Emoji-Schrift des Geräts, keine eigenen oder fremden Grafiken.
 * Tiere ohne passendes Emoji fehlen hier absichtlich und bekommen einen Farbpunkt.
 */
export const ZEICHEN: Record<string, string> = {
  haupteingang: '🎟️', ausgang: '🚪', gondwanaland: '🌴',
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
