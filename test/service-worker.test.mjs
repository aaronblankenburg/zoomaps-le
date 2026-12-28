import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const SCOPE = 'https://example.org/zoomaps-le/';
const handlers = {}, stores = new Map(), skipWaiting = mock.fn(), claim = mock.fn();
const path = (r) => new URL(typeof r === 'string' ? r : r.url, SCOPE).pathname;
const open = async (name) => {
  if (!stores.has(name)) stores.set(name, new Map());
  const s = stores.get(name);
  return { addAll: async (l) => { for (const r of l) s.set(path(r), 'cached'); }, match: async (r) => s.get(path(r)) };
};
globalThis.self = { addEventListener: (n, f) => { handlers[n] = f; }, registration: { scope: SCOPE }, skipWaiting, clients: { claim } };
globalThis.caches = { open: mock.fn(open), keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) };
globalThis.fetch = mock.fn(async () => 'network');
await import('../src/sw.js');

/** Runs a handler and waits for what it hands over. */
const run = async (name, event = {}) => { let result; handlers[name]({ ...event, waitUntil: (p) => { result = p; }, respondWith: (p) => { result = p; } }); return result; };
const request = (url, more = {}) => ({ request: { method: 'GET', mode: 'no-cors', url: new URL(url, SCOPE).href, ...more } });

test('Activating removes only old caches of this app', async () => {
  await open('zoomaps-old'); await open('other-app');
  await run('install'); await run('activate');
  assert.deepEqual([...stores.keys()].sort(), ['other-app', 'zoomaps-']);
  assert.equal(claim.mock.callCount(), 1);
});

test('Only the agreed message applies an update', () => {
  handlers.message({ data: 'something' });
  assert.equal(skipWaiting.mock.callCount(), 0);
  handlers.message({ data: 'apply-update' }); handlers.message({ data: 'uebernehmen' });
  assert.equal(skipWaiting.mock.callCount(), 2);
});

test('Cache first, then the network; pages always get the start page', async () => {
  (await open('zoomaps-')).addAll(['./', './app.js']);
  assert.equal(await run('fetch', request('app.js')), 'cached');
  assert.equal(await run('fetch', request('missing.js')), 'network');
  assert.equal(await run('fetch', request('?source=pwa', { mode: 'navigate' })), 'cached');
  assert.equal(await run('fetch', request('imprint.html', { mode: 'navigate' })), 'network');
});

test('Foreign addresses and other methods are left alone, a broken cache is bypassed', async () => {
  assert.equal(await run('fetch', request('https://elsewhere.org/x')), undefined);
  assert.equal(await run('fetch', request('app.js', { method: 'POST' })), undefined);
  caches.open.mock.mockImplementationOnce(async () => { throw new Error('storage gone'); });
  assert.equal(await run('fetch', request('app.js')), 'network');
});
