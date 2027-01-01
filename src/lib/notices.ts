/** Temporary news from the zoo. until: last day it is shown, without it the notice stays until it is removed. */
export interface Notice { text: string; until?: string; places: string[] }

const zooDate = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
/** Texts for these places, each only once. */
export const noticesFor = (all: Notice[], ids: string[], now: Date) =>
  all.filter((n) => (!n.until || zooDate(now) <= n.until) && n.places.some((id) => ids.includes(id))).map((n) => n.text);
