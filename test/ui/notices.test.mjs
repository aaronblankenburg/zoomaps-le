import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const p = await openPage({ now: '2027-01-20T10:00:00+01:00' }).start();
const FEUERLAND = /Feuerland schließt laut Zoo zurzeit schon um 16:30 Uhr/, BOATS = /Vom 8\. bis 25\. Januar fahren laut Zoo keine Boote/;

test('News from the zoo: on the card and with the route, only for its places', () => {
  p.tapMap('pudu');
  assert.match(p.text('card-sessions'), FEUERLAND);
  p.choose('start', 'Eingang');
  p.choose('target', 'Pudu');
  assert.match(p.text('result'), FEUERLAND);
  p.choose('target', 'Koala');
  assert.doesNotMatch(p.text('result'), FEUERLAND);
});

test('Once in the preview of a tour, even with several stops there', () => {
  p.click('tour-open');
  for (const id of ['humboldtpinguin', 'pudu']) p.check(p.$('list-content').querySelector(`input[value="${id}"]`), true);
  p.click(p.$('list-content').querySelector('button.primary'));
  assert.equal(p.text('plan-text').split('Feuerland schließt').length, 2);
  p.click('plan-close');
});

test('Gone after the last day', () => {
  p.choose('target', 'Bootsfahrt');
  assert.match(p.text('result'), BOATS);
  p.setTime('2027-01-26T10:00:00+01:00');
  p.choose('target', 'Koala');
  p.choose('target', 'Bootsfahrt');
  assert.doesNotMatch(p.text('result'), BOATS);
});
