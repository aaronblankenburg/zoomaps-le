import { minutes, zooMinutes } from './sessions.ts';

/** Days as MM-DD, both limits included. Exceptions take precedence. */
export interface Period { from: string; until: string; open: string; closed: string }
export interface OpeningHours { asOf: string; exceptions: Period[]; times: Period[] }

/** If less than this remains per stop for looking around, a tour counts as tight. */
const TIGHT_PER_STOP_MIN = 5;

const zooDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin', month: '2-digit', day: '2-digit', year: 'numeric' }).slice(5);
export const hoursOn = (z: OpeningHours, d: Date) => [...z.exceptions, ...z.times].find((x) => x.from <= zooDay(d) && zooDay(d) <= x.until)!;

export interface TimeStatus {
  /** isOpen: counted from now. Otherwise from the next opening, today or tomorrow. */
  when: 'open' | 'today' | 'tomorrow';
  open: string; closed: string;
  /** Minutes left besides walking. Negative: not feasible even without looking around. */
  rest: number;
  verdict: 'enough' | 'tight' | 'tooMuch';
}
export function timeStatus(z: OpeningHours, now: Date, walkMin: number, stops: number): TimeStatus {
  const clock = zooMinutes(now);
  let day = hoursOn(z, now), when: TimeStatus['when'] = clock < minutes(day.open) ? 'today' : 'open';
  if (clock >= minutes(day.closed)) { day = hoursOn(z, new Date(now.getTime() + 864e5)); when = 'tomorrow'; }
  const rest = minutes(day.closed) - (when === 'open' ? clock : minutes(day.open)) - walkMin;
  return { when, open: day.open, closed: day.closed, rest, verdict: rest < 0 ? 'tooMuch' : rest < stops * TIGHT_PER_STOP_MIN ? 'tight' : 'enough' };
}
