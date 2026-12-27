import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { hint, buildings } = JSON.parse(await readFile(new URL('../data/buildings.json', import.meta.url), 'utf8'));

test('Buildings: complete shapes, plausible heights, source named', () => {
  assert.match(hint, /GeoSN, dl-de\/by-2-0/);
  assert.ok(buildings.filter((b) => b.own).length > 100);
  for (const [i, b] of buildings.entries()) {
    const corners = b.v.length / 3;
    assert.ok(b.rings.every((r) => r.length > 2) && b.roof.length && b.roof.length % 3 === 0 && b.wall.length % 3 === 0 && b.edges.length % 2 === 0, `${i}`);
    assert.ok([...b.roof, ...b.wall, ...b.edges].every((k) => Number.isInteger(k) && k >= 0 && k < corners), `${i}`);
    assert.ok(b.v.every((z, k) => k % 3 !== 2 || (z >= -20 && z < 800)), `${i}`);
  }
});
test('Buildings: Gondwanaland is the tallest hall in the zoo and can be walked into', () => {
  const [tallest] = buildings.filter((b) => b.own).sort((a, b) => Math.max(...b.v.filter((_, i) => i % 3 === 2)) - Math.max(...a.v.filter((_, i) => i % 3 === 2)));
  assert.equal(tallest.zone, 'Gondwanaland');
  assert.equal(tallest.open, 1);
});
test('Buildings: the ape house has its real roof, only once, and opens', () => {
  // Centre of the hall in Pongoland, in metres from the origin.
  const inside = ([x, y], r) => { let i = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) if ((r[a][1] > y) !== (r[b][1] > y) && x < (r[b][0] - r[a][0]) * (y - r[a][1]) / (r[b][1] - r[a][1]) + r[a][0]) i = !i; return i; };
  const hall = buildings.filter((b) => b.rings.some((r) => inside([-304, 362], r)));
  assert.equal(hall.length, 1);
  assert.equal(hall[0].open, 1);
  assert.ok(Math.max(...hall[0].v.filter((_, i) => i % 3 === 2)) > 150);
});
test('Buildings: no towers in the zoo, where the official data measured treetops', () => {
  const area = (r) => Math.abs(r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
  for (const b of buildings.filter((x) => x.own)) {
    const height = Math.max(...b.v.filter((_, i) => i % 3 === 2)) / 10, size = b.rings.reduce((s, r) => s + area(r), 0);
    assert.ok(height <= Math.max(7, 1.2 * Math.sqrt(size)), `${height} m on ${Math.round(size)} m² at ${b.rings[0][0]}`);
  }
});
