import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

// The page replaces the global Event with that of the simulated browser.
const NodeEvent = globalThis.Event;
const registration = Object.assign(new EventTarget(), { waiting: null, installing: null, update: mock.fn(async () => { throw new Error('no network'); }) });
const register = mock.fn(async () => registration), serviceWorker = Object.assign(new EventTarget(), { register, controller: {} });
const p = openPage({ serviceWorker });
const { startOffline } = await import('../../src/offline.ts');
const [hint, button] = [p.$('update'), p.$('update-load')];
const event = (target, name) => target.dispatchEvent(new NodeEvent(name));

test('Not in the dev server', () => {
  globalThis.$env.PROD = false;
  startOffline(hint, button);
  assert.equal(register.mock.callCount(), 0);
  globalThis.$env.PROD = true;
});

test('A new version shows the hint, the button applies it and reloads once', async () => {
  startOffline(hint, button);
  await p.settle();
  assert.equal(String(register.mock.calls[0].arguments[0]), 'https://example.org/zoomaps-le/sw.js');
  assert.equal(hint.hidden, true);
  event(serviceWorker, 'controllerchange');
  assert.equal(p.reloads.count, 0, 'the first installation does not reload');
  registration.installing = new EventTarget();
  event(registration, 'updatefound');
  registration.waiting = { postMessage: mock.fn() };
  event(registration.installing, 'statechange');
  assert.equal(hint.hidden, false);
  button.click();
  assert.deepEqual(registration.waiting.postMessage.mock.calls[0].arguments, ['apply-update']);
  event(serviceWorker, 'controllerchange');
  assert.equal(p.reloads.count, 1);
});

test('Coming back looks for updates, without a network nothing happens', async () => {
  p.fire(document, 'visibilitychange');
  await p.settle();
  assert.equal(registration.update.mock.callCount(), 1);
});

test('A failed registration is only logged', async () => {
  const log = mock.method(console, 'error', () => {});
  register.mock.mockImplementation(async () => { throw new Error('blocked'); });
  startOffline(hint, button);
  await p.settle();
  assert.equal(log.mock.callCount(), 1);
});
