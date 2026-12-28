import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const p = await openPage({
  language: 'en-GB', permission: 'granted', media: ['(prefers-contrast: more)', '(prefers-reduced-motion: reduce)'], sensors: {},
  saved: {
    day: '2026-10-06', stepFree: true, planning: { sessions: true }, wishlist: ['loewe', 'zebra', 'gone'], seen: ['koala'],
    tour: { index: 1, stops: [['koala'], ['loewe'], ['zebra'], ['exit']], sessions: [null, 840, null, null] },
    snapshot: { start: 'pin', startPoint: [12.3690, 51.3500], target: 'loewe', groups: ['Toiletten (WC)'], view: [12.369, 51.35, 18] },
  },
}).start();

test('Continues exactly where it stopped, in English', () => {
  assert.equal(document.documentElement.lang, 'en');
  assert.match(document.title, /unofficial guide/);
  assert.equal(p.text('start'), 'FromPoint on the map');
  assert.match(p.text('summary'), /min.*2\/3 Lion/);
  assert.deepEqual([p.map.getZoom(), ...p.map.getCenter().toArray()], [18, 12.369, 51.35]);
  assert.equal(document.querySelector('#groups [data-group="Toiletten (WC)"]').getAttribute('aria-pressed'), 'true');
  assert.equal(p.$('step-free').checked, true);
  assert.equal(p.$('contrast').checked, true, 'the device asks for more contrast');
  assert.equal(p.text('language'), 'Deutsch');
});

test('English everywhere: lists, card and encyclopedia without German words', () => {
  const german = /\b(und|der|die|das|nicht|Gehe|Uhr)\b/;
  for (const id of ['now', 'nearby-open', 'tour-open', 'encyclopedia-open']) { p.click(id); assert.doesNotMatch(p.text('list-title') + p.text('list-content').replace(/Zoo Leipzig/g, ''), german, id); p.click('list-close'); }
  p.tapMap('okapi');
  assert.match(p.text('card-text'), /min from Point on the map · Africa/);
  p.click('card-close');
});

test('Unknown entries of the wish list are dropped, granted permission starts GPS', () => {
  p.click('card-tour');
  p.click('tour-open');
  assert.equal(p.$('list-content').querySelector('input[value="loewe"]').hasAttribute('checked'), true);
  p.click('list-close');
  assert.equal([...p.watches.values()].filter((w) => w.on).length, 1);
});

test('A session that has already begun is mentioned', () => {
  p.setTime('2026-10-06T14:02:00+02:00'); p.gps();
  assert.match(p.text('summary'), /14:00/);
  assert.match(p.text('summary'), /(already have started|begun|started)/i);
});

test('Reduced motion: the map jumps instead of gliding', async () => {
  p.click('overview'); p.draw();
  assert.equal(p.map.lastFit.animate, false);
  p.click('perspective');
  await p.settle();
  p.draw(3);
  assert.equal(Math.round(p.map.getPitch()), 60);
  p.click('perspective');
  await p.settle();
});

test('A page that was left no longer writes to the storage', () => {
  p.fire(p.window, 'pagehide');
  const before = JSON.stringify(p.saved().snapshot);
  p.click('clear-target');
  assert.equal(JSON.stringify(p.saved().snapshot), before);
  p.fire(p.window, 'pageshow', { persisted: true });
  p.choose('target', 'okapi');
  assert.notEqual(JSON.stringify(p.saved().snapshot), before);
});
