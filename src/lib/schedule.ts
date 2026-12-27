/** Time planned for a feeding or keeper talk, from its beginning. */
export const SESSION_MIN = 15;
/** Assumption for all other stops, only used when planning with sessions. */
export const STOP_MIN = 10;
/** How much earlier the plan should get you there. */
export const BUFFER_MIN = 3;

export interface Leg { arrive: number; leave: number; session: number | null; missed: boolean }

/** Schedule of a fixed order, everything in minutes. sessions: start times per stop; duration: stay without a session. */
export function schedule(start: number, paths: number[], sessions: number[][], duration: number[]): Leg[] {
  let clock = start;
  return paths.map((path, i) => {
    const arrive = clock + path, session = sessions[i].find((x) => x >= arrive) ?? null;
    clock = session === null ? arrive + duration[i] : session + SESSION_MIN;
    return { arrive, leave: clock, session, missed: session === null && sessions[i].some((x) => x >= start) };
  });
}

/**
 * Rates orders for orderStops(): first as many sessions as possible, then done before closing, then short.
 * Paths in minutes; wayOut: path from the stop to the exit, 0 if irrelevant.
 */
export function withSessions(start: number, closing: number, sessions: number[][], wayOut: number[]) {
  const remaining = sessions.map((l) => l.filter((x) => x >= start));
  return (tour: number[], path: (from: number, to: number) => number): number => {
    let clock = start, walked = 0, missed = 0, from = -1;
    for (const h of tour) {
      const w = path(from, h);
      clock += w; walked += w; from = h;
      let session = -1;
      for (const x of remaining[h]) if (x >= clock + BUFFER_MIN) { session = x; break; }
      if (session >= 0) clock = session + SESSION_MIN;
      else { clock += STOP_MIN; if (remaining[h].length) missed++; }
    }
    if (from >= 0) { clock += wayOut[from]; walked += wayOut[from]; }
    return missed * 1e5 + Math.max(0, clock - closing) * 100 + (clock - start) + walked;
  };
}
