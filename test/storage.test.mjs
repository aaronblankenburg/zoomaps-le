import test from 'node:test';
import assert from 'node:assert/strict';

const KEY = 'zoopfad-le', store = new Map();
let blocked = false;
const guard = (f) => (...a) => { if (blocked) throw new Error('private mode'); return f(...a); };
globalThis.localStorage = { getItem: guard((k) => store.get(k) ?? null), setItem: guard((k, v) => store.set(k, v)), removeItem: guard((k) => store.delete(k)) };
const { isExpired, loadSaved, saveState } = await import('../src/lib/storage.ts');
const at = (iso) => { Date.now = () => Date.parse(iso); };

test('The visit is valid for the day, settings stay', () => {
  at('2026-10-06T10:00:00+02:00');
  saveState({ wishlist: ['koala'], contrast: true });
  assert.deepEqual(JSON.parse(store.get(KEY)), { wishlist: ['koala'], contrast: true, day: '2026-10-06' });
  assert.equal(isExpired(), false);
  at('2026-10-07T10:00:00+02:00');
  assert.equal(isExpired(), true);
  assert.deepEqual(loadSaved(), { contrast: true });
});

test('After closing time a selection is already for tomorrow, a tour underway is not', () => {
  at('2026-10-06T19:00:00+02:00'); store.clear();
  saveState({ wishlist: ['koala'] });
  assert.equal(JSON.parse(store.get(KEY)).day, '2026-10-07');
  saveState({ tour: { stops: [['koala']], index: 0 } });
  assert.equal(JSON.parse(store.get(KEY)).day, '2026-10-06');
});

test('Emptied means removed', () => {
  store.clear();
  saveState({ wishlist: ['koala'] });
  saveState({ wishlist: [], tour: undefined });
  assert.equal(store.has(KEY), false);
});

test('Broken content and a blocked storage do no harm', () => {
  for (const v of ['{', 'null', '5']) { store.set(KEY, v); assert.deepEqual(loadSaved(), {}); }
  blocked = true;
  assert.deepEqual(loadSaved(), {});
  saveState({ contrast: true });
  assert.equal(isExpired(), false);
  blocked = false;
});
