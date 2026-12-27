export interface Session { time: string; name: string; kind: ('F' | 'K')[]; target: string; where: string; /** Icon, in case the target itself is not an animal. */ animal?: string }
export interface DayPlan { ongoing: Session[]; nearest: Session[]; later: Session[]; past: Session[] }

/** The zoo does not state the duration. For this long a session counts as just begun. */
export const ONGOING_MIN = 15;
/** After this the app points out that the times may be outdated. */
const STALE_DAYS = 90;

export const minutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };

/** Minutes since midnight in Leipzig, whatever time zone the device is in. */
export function zooMinutes(now: Date): number {
  return minutes(now.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }));
}

export function dayPlan(sessions: Session[], now: number): DayPlan {
  const upcoming = sessions.filter((t) => minutes(t.time) > now).sort((a, b) => minutes(a.time) - minutes(b.time));
  const since = (t: Session) => now - minutes(t.time);
  return {
    ongoing: sessions.filter((t) => since(t) >= 0 && since(t) < ONGOING_MIN),
    nearest: upcoming.filter((t) => t.time === upcoming[0].time),
    later: upcoming.filter((t) => t.time !== upcoming[0].time),
    past: sessions.filter((t) => since(t) >= ONGOING_MIN),
  };
}

export const isStale = (asOf: string, now: Date) => now.getTime() - Date.parse(asOf) > STALE_DAYS * 864e5;
