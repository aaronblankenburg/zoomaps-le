import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const p = openPage(), { document } = p;
const { startSheet } = await import('../../src/sheet.ts');
const [panel, line, sheet, card] = ['panel', 'compact', 'details', 'card'].map(p.$);
let height = 0, open = false, wide = false;
const size = (e, k, get) => Object.defineProperty(e, k, { get, configurable: true });
size(line, 'offsetHeight', () => 60);
size(sheet, 'scrollHeight', () => 1000);
size(sheet, 'offsetHeight', () => parseFloat(sheet.style.height) || height);
const setOpen = mock.fn((on) => { open = on; height = on ? 608 : 0; }), closeCard = mock.fn(), expandCard = mock.fn();
const reset = startSheet({ panel, line, sheet, card, isWide: () => wide, isOpen: () => open, setOpen, closeCard, expandCard });

let time = 0;
const touch = (target, name, x, y, ms = 10, fingers = 1) => p.fire(target, name, { touches: Array.from({ length: fingers }, () => ({ clientX: x, clientY: y })), timeStamp: time += ms });
/** Pulls from y to y in ten steps of ms each, then waits before letting go. */
const pull = (target, from, to, ms, rest = 200, end = 'touchend') => {
  touch(target, 'touchstart', 100, from);
  for (let i = 1; i <= 10; i++) touch(target, 'touchmove', 100, from + ((to - from) * i) / 10, ms);
  touch(target, end, 100, to, rest);
};
const px = () => Math.round(parseFloat(sheet.style.height));

test('Slowly up from the line: opens and settles on the nearest step', () => {
  pull(line, 700, 500, 100);
  assert.equal(open, true);
  assert.equal(px(), Math.round(780 * 0.33));
  p.wait(220);
  assert.equal(px(), Math.round(780 * 0.33), 'half open keeps its height');
});

test('A fling up opens everything, then the height follows the content', () => {
  pull(sheet, 500, 400, 5, 10);
  assert.equal(px(), Math.round(780 * 0.78));
  p.wait(220);
  assert.equal(sheet.style.height, '');
});

test('A fling down goes one step lower, the next one closes', () => {
  pull(sheet, 200, 300, 5, 10);
  p.wait(220);
  assert.equal(px(), Math.round(780 * 0.33));
  pull(sheet, 200, 300, 5, 10);
  p.wait(220);
  assert.equal(open, false);
  assert.equal(sheet.style.height, '');
});

test('Sideways, with two fingers, on wide screens and in scrolled content nothing is pulled', () => {
  const calls = setOpen.mock.callCount();
  touch(line, 'touchstart', 100, 700); touch(line, 'touchmove', 102, 700); touch(line, 'touchmove', 200, 690); touch(line, 'touchmove', 200, 500); touch(line, 'touchend', 200, 500);
  touch(line, 'touchstart', 100, 700, 10, 2); touch(line, 'touchmove', 100, 500); touch(line, 'touchend', 100, 500);
  wide = true; pull(line, 700, 500, 100); wide = false;
  pull(line, 500, 700, 100);
  assert.equal(setOpen.mock.callCount(), calls);
  open = true; height = 608; sheet.scrollTop = 50;
  pull(sheet, 200, 400, 50);
  assert.equal(sheet.style.height, '');
  sheet.scrollTop = 0; open = false; height = 0;
});

test('Card: down closes, up expands, a short way or an abort does nothing', () => {
  pull(card, 600, 700, 100);
  assert.equal(closeCard.mock.callCount(), 1);
  pull(card, 600, 500, 100);
  assert.equal(expandCard.mock.callCount(), 1);
  pull(card, 600, 620, 100);
  pull(card, 600, 700, 100, 200, 'touchcancel');
  assert.deepEqual([closeCard, expandCard].map((f) => f.mock.callCount()), [1, 1]);
  assert.equal(card.style.transform, '');
});

test('Reduced motion: settles without a transition', () => {
  p.matching.add('(prefers-reduced-motion: reduce)');
  pull(line, 700, 200, 100);
  assert.equal(sheet.style.transition, '');
  assert.equal(open, true);
});

test('A button resets the height, but not in the middle of pulling', () => {
  touch(sheet, 'touchstart', 100, 200); touch(sheet, 'touchmove', 100, 300);
  const before = sheet.style.height;
  assert.notEqual(before, '');
  reset();
  assert.equal(sheet.style.height, before);
  touch(sheet, 'touchend', 100, 300, 200);
  reset();
  assert.equal(sheet.style.height, '');
  assert.ok(document);
});

test('Little content: only two steps', () => {
  size(sheet, 'scrollHeight', () => 200); open = false; height = 0;
  pull(line, 700, 600, 100);
  assert.equal(open, true);
  assert.equal(sheet.style.height, '');
});
