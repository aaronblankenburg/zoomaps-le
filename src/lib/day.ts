import { minutes, zooMinutes } from './sessions.ts';
import { hoursOn, type OpeningHours } from './opening-hours.ts';

const date = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = (now: Date) => date(now);
/** The day a selection is valid for: today, after closing time already tomorrow, unless one is still underway. */
export const validDay = (z: OpeningHours, now: Date, underway: boolean) =>
  date(!underway && zooMinutes(now) >= minutes(hoursOn(z, now).closed) ? new Date(now.getTime() + 864e5) : now);
