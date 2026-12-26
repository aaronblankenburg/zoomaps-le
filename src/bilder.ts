/** Bilder für Tiere ohne passendes Emoji: src/tierbilder/<Tier-id>.svg, eingebettet als data-URI. Herkunft im README. */
const dateien = import.meta.glob<string>('./tierbilder/*.svg', { eager: true, query: '?inline', import: 'default' });
export const BILDER: Record<string, string> = Object.fromEntries(Object.entries(dateien).map(([pfad, bild]) => [pfad.slice(13, -4), bild]));
