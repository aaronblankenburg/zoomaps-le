import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ablauf, mitTerminen } from '../src/lib/ablauf.ts';
import { blick, drehung, kartenneigung } from '../src/lib/blick.ts';
import { ordne } from '../src/lib/tour.ts';
import { gilt, heute } from '../src/lib/tag.ts';

const alle = (l: number[]): number[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => alle(l.filter((_, j) => j !== i)).map((r) => [x, ...r])));

test('Ablauf: warten, 15 Minuten bleiben, Verpasstes', () => {
  const [a, b, c] = ablauf(600, [5, 5, 10], [[615], [], [630, 900]], [10, 10, 10]);
  assert.deepEqual([a.an, a.termin, a.ab], [605, 615, 630]);
  assert.deepEqual([b.an, b.termin, b.ab], [635, null, 645]);
  assert.deepEqual([c.an, c.termin, c.verpasst], [655, 900, false]);
  assert.equal(ablauf(600, [40], [[630]], [10])[0].verpasst, true);
  assert.equal(ablauf(600, [40], [[500]], [10])[0].verpasst, false);
});

test('Tour mit Terminen und Ausgang: fast immer so gut wie alle Reihenfolgen durchprobiert', () => {
  let z = 11;
  const zufall = () => (z = (z * 16807) % 2147483647) / 2147483647;
  let schlechter = 0;
  for (let lauf = 0; lauf < 40; lauf++) {
    const p = Array.from({ length: 6 }, () => [zufall() * 10, zufall() * 10]);
    const d = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const k = p.map((a) => p.map((b) => d(a, b))), s = p.map((b) => d([5, 0], b));
    const termine = p.map((_, i) => (i < 3 ? [600 + Math.floor(zufall() * 180)] : []));
    const wert = mitTerminen(600, 1020, termine, p.map((b) => d([5, 0], b)));
    const weg = (a: number, b: number) => (a < 0 ? s[b] : k[a][b]);
    const t = ordne(s, k, wert, [0, 1, 2, 3, 4, 5].sort((a, b) => (termine[a][0] ?? 0) - (termine[b][0] ?? 0)));
    const beste = Math.min(...alle([0, 1, 2, 3, 4, 5]).map((x) => wert(x, weg)));
    // Nie einen Termin mehr verpassen als nötig.
    assert.equal(Math.floor(wert(t, weg) / 1e5), Math.floor(beste / 1e5), `${lauf}`);
    if (wert(t, weg) > beste + 5) schlechter++;
  }
  assert.ok(schlechter <= 2, `${schlechter}`);
});

test('Mit Ausgang endet die Tour in dessen Nähe', () => {
  const x = [100, 200, 300], k = x.map((a) => x.map((b) => Math.abs(a - b)));
  const weg = (aus: number) => ordne(x, k, (t, w) => t.reduce((m, h, i) => m + w(i ? t[i - 1] : -1, h), 0) + Math.abs(x[t.at(-1)!] - aus));
  assert.equal(weg(300).at(-1), 2);
  assert.equal(weg(300)[0], 0);
});

test('Blickrichtung und Neigung aus den Sensorwinkeln', () => {
  const nah = (a: number, b: number) => assert.ok(Math.abs(drehung(a, b)) < 0.01, `${a} ${b}`);
  for (const beta of [0, 30, 60, 90]) for (const kurs of [0, 90, 200, 315]) {
    const b = blick(360 - kurs, beta, 0);
    nah(b.richtung, kurs);
    assert.ok(Math.abs(b.neigung - beta) < 0.01);
  }
  // Querformat: Gerät 90° nach links gedreht, Oberkante des Bildes ist die rechte Seite.
  nah(blick(90, 0, 0, 90).richtung, 0);
  nah(blick(270, 0, 0, 270).richtung, 0);
  assert.deepEqual([0, 45, 90].map(kartenneigung), [0, 56.25, 68]);
  assert.equal(drehung(350, 10), 20);
  assert.equal(drehung(10, 350), -20);
});

test('Gespeicherter Tag: heute, nach Zooschluss morgen, unterwegs weiter heute', async () => {
  const z = JSON.parse(await readFile(new URL('../data/oeffnungszeiten.json', import.meta.url), 'utf8'));
  const d = (s: string) => new Date(s);
  assert.equal(heute(d('2026-12-27T23:30:00Z')), '2026-12-28');
  assert.equal(gilt(z, d('2026-12-27T12:00:00+01:00'), false), '2026-12-27');
  assert.equal(gilt(z, d('2026-12-27T19:00:00+01:00'), false), '2026-12-28');
  assert.equal(gilt(z, d('2026-12-31T16:00:00+01:00'), false), '2027-01-01');
  assert.equal(gilt(z, d('2026-12-27T17:10:00+01:00'), true), '2026-12-27');
});

test('Speicher: Auswahl und Gesehenes gelten nur für den Tag, Einstellungen bleiben', async (t) => {
  const inhalt = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => inhalt.get(k) ?? null, setItem: (k: string, v: string) => inhalt.set(k, v), removeItem: (k: string) => inhalt.delete(k) } });
  const { lies, merke } = await import('../src/lib/speicher.ts');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T12:00:00+01:00') });
  merke({ kontrast: true, merkliste: ['okapi'], gesehen: ['koala'] });
  assert.deepEqual(lies().gesehen, ['koala']);
  merke({ merkliste: [] });
  assert.equal(lies().tag, '2026-12-27');
  t.mock.timers.setTime(Date.parse('2026-12-28T09:00:00+01:00'));
  assert.deepEqual(lies(), { kontrast: true });
});
