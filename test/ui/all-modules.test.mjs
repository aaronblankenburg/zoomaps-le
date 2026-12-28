import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { openPage } from '../support/app.mjs';

// The coverage report only knows files that were loaded. This way a new one without tests lowers the result instead of being missing.
test('Every module loads on its own', async () => {
  openPage();
  for (const folder of ['src', 'src/lib', 'scripts/lib']) {
    for (const d of await readdir(new URL(`../../${folder}/`, import.meta.url))) if (/\.(ts|mjs)$/.test(d) && !d.endsWith('.d.ts')) assert.ok(await import(`../../${folder}/${d}`), d);
  }
});
