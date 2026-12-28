import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const errors = mock.method(console, 'error', () => {});
const p = await openPage({ broken: true, geolocation: false, viewport: false, permission: 'error', saved: { day: '2026-10-01', wishlist: ['koala'], snapshot: { target: 'koala' }, contrast: true } }).start();

test('Without WebGL the search and the route still work', () => {
  assert.equal(p.$('map-error').hidden, false);
  assert.equal(errors.mock.callCount(), 1);
  p.choose('start', 'Koala');
  p.choose('target', 'Löwe');
  assert.match(p.text('result'), /^\d+ Min\./);
});

test('A visit from an earlier day is gone, settings stay', () => {
  assert.equal(p.saved().wishlist, undefined);
  assert.equal(p.saved().contrast, true);
});

test('Without a position service the button explains it', () => {
  p.click('me');
  assert.match(p.text('notice'), /gibt hier keinen Standort frei/);
  assert.equal(p.$('me').getAttribute('aria-pressed'), 'false');
});

test('The 3D button does nothing without a map', async () => {
  p.click('perspective');
  await p.settle();
  assert.equal(document.body.classList.contains('first-person'), false);
});
