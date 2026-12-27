import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isStale, minutes, dayPlan, zooMinutes, type Session } from '../src/lib/sessions.ts';
import { hoursOn, timeStatus, type OpeningHours } from '../src/lib/opening-hours.ts';
import { orderStops } from '../src/lib/tour.ts';
import { describe } from '../src/lib/directions.ts';
import type { Point } from '../src/lib/geo.ts';

const readJson = async (d: string) => JSON.parse(await readFile(new URL(`../data/${d}.json`, import.meta.url), 'utf8'));
const { sessions } = await readJson('sessions') as { sessions: Session[] };
const names = (l: Session[]) => l.map((t) => `${t.time} ${t.name}`);

test('Sessions: targets known, times valid and sorted', async () => {
  const ids = new Set([...(await readJson('animals')).animals, ...(await readJson('facilities')).facilities].map((t: { id: string }) => t.id));
  sessions.forEach((t, i) => {
    assert.match(t.time, /^\d\d:\d\d$/);
    assert.ok(ids.has(t.target) && t.kind.length && t.where, t.name);
    if (i) assert.ok(minutes(t.time) >= minutes(sessions[i - 1].time));
  });
});

test('Day plan: before, during, simultaneous, after the last one', () => {
  const planAt = (z: string) => dayPlan(sessions, minutes(z));
  assert.deepEqual(names(planAt('08:00').nearest), ['10:00 Pinguine']);
  assert.equal(planAt('08:00').past.length, 0);
  const p = planAt('14:00');
  assert.deepEqual(names(p.ongoing), ['14:00 Afrikanische Raubtiere', '14:00 Riesenotter']);
  assert.deepEqual(names(p.nearest), ['14:30 Schabrackentapir', '14:30 Pinguine']);
  assert.equal(planAt('14:15').ongoing.length, 0);
  const all = planAt('13:40');
  assert.equal(all.ongoing.length + all.nearest.length + all.later.length + all.past.length, sessions.length);
  assert.deepEqual([planAt('16:00').nearest, planAt('16:00').later], [[], []]);
});

test('Zoo time applies regardless of the device zone, summer and winter; age of the data', () => {
  assert.equal(zooMinutes(new Date('2026-12-26T13:05:00Z')), minutes('14:05'));
  assert.equal(zooMinutes(new Date('2026-07-01T12:05:00Z')), minutes('14:05'));
  assert.equal(zooMinutes(new Date('2026-12-26T23:10:00Z')), minutes('00:10'));
  assert.equal(isStale('2026-12-26', new Date('2027-01-10')), false);
  assert.equal(isStale('2026-12-26', new Date('2027-06-01')), true);
});

test('Tour: at most 3 % longer than the optimum, one-way and unreachable targets', () => {
  let z = 7;
  const random = () => (z = (z * 16807) % 2147483647) / 2147483647;
  const all = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => all(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));
  for (let round = 0; round < 20; round++) {
    const p = Array.from({ length: 7 }, () => [random(), random()]);
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) * (a[0] < b[0] ? 1.4 : 1);
    const k = p.map((a) => p.map((b) => d(a, b))), s = p.map((b) => d([0, 0], b));
    const l = (t: number[]) => t.reduce((x, y, i) => x + (i ? k[t[i - 1]][y] : s[y]), 0);
    const t = orderStops(s, k);
    assert.deepEqual([...t].sort(), [0, 1, 2, 3, 4, 5, 6]);
    assert.ok(l(t) <= 1.03 * Math.min(...all([0, 1, 2, 3, 4, 5, 6]).map(l)) + 0.02, `${round}`);
  }
  assert.deepEqual(orderStops([Infinity, 5, 1], [[0, Infinity, Infinity], [Infinity, 0, 1], [Infinity, 1, 0]]), [2, 1, 0]);
  assert.deepEqual(orderStops([], []), []);
});

test('Directions: heading, turns, no jags, orientation', () => {
  const P = (x: number, y: number): Point => [12.37 + x / 69450, 51.35 + y / 111195];
  const s = describe([P(0, 0), P(1, 30), P(0, 60), P(0, 100), P(80, 100), P(80, 20)], [{ name: 'Löwe', point: P(3, 105) }, { name: 'Zebra', point: P(200, 0) }]);
  assert.deepEqual(s.map((x) => x.direction), ['go', 'right', 'right']);
  assert.equal(s[0].compass, 0);
  assert.deepEqual(s.map((x) => Math.round(x.metres / 10) * 10), [100, 80, 80]);
  assert.deepEqual(s.map((x) => x.near), [undefined, 'Löwe', undefined]);
  assert.equal(describe([P(0, 0), P(0, 50), P(-50, 50)])[1].direction, 'left');
});

test('Opening hours: every day of the year exactly once, changes, exceptions, time status', async () => {
  const z = await readJson('opening-hours') as OpeningHours;
  for (let i = 0; i < 366; i++) {
    const d = new Date(Date.UTC(2028, 0, 1 + i, 11)), day = d.toISOString().slice(5, 10);
    assert.equal(z.times.filter((x) => x.from <= day && day <= x.until).length, 1, day);
  }
  const closed = (d: string) => hoursOn(z, new Date(`${d}T12:00:00Z`)).closed;
  assert.deepEqual(['2027-03-20', '2027-03-21', '2027-04-30', '2027-05-01', '2027-09-30', '2027-10-01', '2027-10-31', '2027-11-01', '2026-12-24', '2026-12-25', '2026-12-31'].map(closed),
    ['17:00', '18:00', '18:00', '19:00', '19:00', '18:00', '18:00', '17:00', '15:00', '17:00', '15:00']);
  // Shortly after midnight in Leipzig the new day already counts.
  assert.equal(hoursOn(z, new Date('2027-04-30T22:30:00Z')).closed, '19:00');
  const snap = (d: string, walkTime: number, stops: number) => { const l = timeStatus(z, new Date(d), walkTime, stops); return [l.when, l.closed, l.rest, l.verdict]; };
  assert.deepEqual(snap('2026-12-27T15:00:00+01:00', 40, 5), ['open', '17:00', 80, 'enough']);
  assert.deepEqual(snap('2026-12-27T16:00:00+01:00', 40, 5), ['open', '17:00', 20, 'tight']);
  assert.deepEqual(snap('2026-12-27T16:30:00+01:00', 40, 5), ['open', '17:00', -10, 'tooMuch']);
  assert.deepEqual(snap('2026-12-27T08:00:00+01:00', 40, 5), ['today', '17:00', 440, 'enough']);
  assert.deepEqual(snap('2026-12-30T17:00:00+01:00', 40, 5), ['tomorrow', '15:00', 320, 'enough']);
});
