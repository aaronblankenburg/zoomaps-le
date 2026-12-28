/** Images for the gates and for animals without a fitting emoji, embedded as data URIs. For their origin see the README. */
const files = import.meta.glob<string>('./animal-images/*.svg', { eager: true, query: '?inline', import: 'default' });
/** Id of the animal or gate -> file name in src/animal-images/. */
const FILE_NAMES: Record<string, string> = {
  'main-entrance': 'gate-in',
  exit: 'gate-out',
  capybara: 'capybara',
  erdmaennchen: 'meerkat',
  fischkatze: 'fishing-cat',
  gaensegeier: 'griffon-vulture',
  'grosser-ameisenbaer': 'giant-anteater',
  guanako: 'guanaco',
  hornvogel: 'hornbill',
  hyaene: 'hyena',
  'kirk-dikdik': 'kirks-dik-dik',
  kronenmaki: 'crowned-lemur',
  nandu: 'rhea',
  okapi: 'okapi',
  'roter-panda': 'red-panda',
  saebelantilope: 'scimitar-oryx',
  schabrackentapir: 'malayan-tapir',
  schuppentier: 'pangolin',
  'seevoegel-pelikan-feuerland': 'pelican',
  stachelschwein: 'porcupine',
  thomsongazelle: 'thomsons-gazelle',
  truthahngeier: 'turkey-vulture',
  weissnackenkranich: 'white-naped-crane',
};
export const IMAGES: Record<string, string> = Object.fromEntries(Object.entries(FILE_NAMES).map(([id, name]) => [id, files[`./animal-images/${name}.svg`]]));
IMAGES['shop-exit'] = IMAGES.exit;
