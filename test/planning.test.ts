import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { schedule, withSessions } from '../src/lib/schedule.ts';
import { heading, rotation, mapPitch } from '../src/lib/heading.ts';
import { orderStops } from '../src/lib/tour.ts';
import { validDay, today } from '../src/lib/day.ts';

const all = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => all(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));

test('Schedule: wait, stay 15 minutes, missed sessions', () => {
  const [a, b, c] = schedule(600, [5, 5, 10], [[615], [], [630, 900]], [10, 10, 10]);
  assert.deepEqual([a.arrive, a.session, a.leave], [605, 615, 630]);
  assert.deepEqual([b.arrive, b.session, b.leave], [635, null, 645]);
  assert.deepEqual([c.arrive, c.session, c.missed], [655, 900, false]);
  assert.equal(schedule(600, [40], [[630]], [10])[0].missed, true);
  assert.equal(schedule(600, [40], [[500]], [10])[0].missed, false);
});

test('Tour with sessions and exit: almost always as good as trying every order', () => {
  let z = 11;
  const random = () => (z = (z * 16807) % 2147483647) / 2147483647;
  let worse = 0;
  for (let round = 0; round < 40; round++) {
    const p = Array.from({ length: 6 }, () => [random() * 10, random() * 10]);
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const k = p.map((a) => p.map((b) => d(a, b))), s = p.map((b) => d([5, 0], b));
    const sessions = p.map((_, i) => (i < 3 ? [600 + Math.floor(random() * 180)] : []));
    const value = withSessions(600, 1020, sessions, p.map((b) => d([5, 0], b)));
    const path = (a: number, b: number) => (a < 0 ? s[b] : k[a][b]);
    const t = orderStops(s, k, value, [0, 1, 2, 3, 4, 5].sort((a, b) => (sessions[a][0] ?? 0) - (sessions[b][0] ?? 0)));
    const best = Math.min(...all([0, 1, 2, 3, 4, 5]).map((x) => value(x, path)));
    // Never miss more sessions than necessary.
    assert.equal(Math.floor(value(t, path) / 1e5), Math.floor(best / 1e5), `${round}`);
    if (value(t, path) > best + 5) worse++;
  }
  assert.ok(worse <= 2, `${worse}`);
});

test('With the exit included the tour ends near it', () => {
  const x = [100, 200, 300], k = x.map((a) => x.map((b) => Math.abs(a - b)));
  const path = (out: number) => orderStops(x, k, (t, w) => t.reduce((m, h, i) => m + w(i ? t[i - 1] : -1, h), 0) + Math.abs(x[t.at(-1)!] - out));
  assert.equal(path(300).at(-1), 2);
  assert.equal(path(300)[0], 0);
});

test('Heading and tilt from the sensor angles', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(rotation(a, b)) < 0.01, `${a} ${b}`);
  for (const beta of [0, 30, 60, 90]) for (const course of [0, 90, 200, 315]) {
    const b = heading(360 - course, beta, 0);
    near(b.direction, course);
    assert.ok(Math.abs(b.tilt - beta) < 0.01);
  }
  // Landscape: device turned 90° to the left, the top edge of the picture is the right side.
  near(heading(90, 0, 0, 90).direction, 0);
  near(heading(270, 0, 0, 270).direction, 0);
  assert.deepEqual([0, 45, 90].map(mapPitch), [0, 56.25, 68]);
  assert.equal(rotation(350, 10), 20);
  assert.equal(rotation(10, 350), -20);
});

test('Saved day: today, after closing tomorrow, underway still today', async () => {
  const z = JSON.parse(await readFile(new URL('../data/opening-hours.json', import.meta.url), 'utf8'));
  const d = (s: string) => new Date(s);
  assert.equal(today(d('2026-12-27T23:30:00Z')), '2026-12-28');
  assert.equal(validDay(z, d('2026-12-27T12:00:00+01:00'), false), '2026-12-27');
  assert.equal(validDay(z, d('2026-12-27T19:00:00+01:00'), false), '2026-12-28');
  assert.equal(validDay(z, d('2026-12-31T16:00:00+01:00'), false), '2027-01-01');
  assert.equal(validDay(z, d('2026-12-27T17:10:00+01:00'), true), '2026-12-27');
});

test('Storage: selection and seen animals last for the day only, settings stay', async (t) => {
  const content = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => content.get(k) ?? null, setItem: (k: string, v: string) => content.set(k, v), removeItem: (k: string) => content.delete(k) } });
  const { loadSaved, saveState } = await import('../src/lib/storage.ts');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T12:00:00+01:00') });
  saveState({ contrast: true, wishlist: ['okapi'], seen: ['koala'] });
  assert.deepEqual(loadSaved().seen, ['koala']);
  saveState({ wishlist: [] });
  assert.equal(loadSaved().day, '2026-12-27');
  t.mock.timers.setTime(Date.parse('2026-12-28T09:00:00+01:00'));
  assert.deepEqual(loadSaved(), { contrast: true });
});
