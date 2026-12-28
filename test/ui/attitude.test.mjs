import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const p = openPage();
const { requestSensors, watchAttitude } = await import('../../src/attitude.ts');
const near = (a, b) => assert.ok(Math.abs(((a - b + 540) % 360) - 180) < 1, `${a} ≉ ${b}`);
const watch = () => { const seen = []; return { seen, stop: watchAttitude((direction, tilt) => seen.push({ direction, tilt })) }; };
const report = (name, values) => p.fire(p.window, name, { alpha: 0, beta: 0, gamma: 0, absolute: false, ...values });

test('Permission: absent, not needed, granted, refused, failed', async () => {
  const ask = (D) => { globalThis.DeviceOrientationEvent = D; return requestSensors(); };
  assert.equal(await ask(undefined), false);
  assert.equal(await ask({}), true);
  assert.equal(await ask({ requestPermission: async () => 'granted' }), true);
  assert.equal(await ask({ requestPermission: async () => 'denied' }), false);
  assert.equal(await ask({ requestPermission: async () => { throw new Error('no tap'); } }), false);
});

test('Android: the event with a compass counts, the relative one is then ignored', () => {
  const { seen, stop } = watch();
  report('deviceorientation', { alpha: 90 });
  assert.equal(seen[0].direction, null, 'no compass yet');
  report('deviceorientationabsolute', { alpha: 90 });
  near(seen[1].direction, 270);
  report('deviceorientation', { alpha: 10 });
  assert.equal(seen.length, 2);
  report('deviceorientationabsolute', { alpha: null });
  assert.equal(seen.length, 2, 'without a sensor nothing is reported');
  stop();
  report('deviceorientationabsolute', { alpha: 90 });
  assert.equal(seen.length, 2);
});

test('iOS: the compass fixes the arbitrary zero point and corrects it slowly', () => {
  const { seen, stop } = watch();
  report('deviceorientation', { alpha: 0, webkitCompassHeading: 100 });
  near(seen.at(-1).direction, 100);
  report('deviceorientation', { alpha: 0, webkitCompassHeading: 110 });
  near(seen.at(-1).direction, 101);
  report('deviceorientation', { alpha: 0, beta: 80, webkitCompassHeading: 200 });
  near(seen.at(-1).direction, 101);
  assert.ok(Math.abs(seen.at(-1).tilt - 80) < 1);
  report('deviceorientation', { alpha: 0, webkitCompassHeading: -1 });
  near(seen.at(-1).direction, 101);
  stop();
});
