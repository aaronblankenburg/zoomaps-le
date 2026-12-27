import test from 'node:test';
import assert from 'node:assert/strict';
import { startBrowser } from './browser.mjs';

test('Offline and new version', { timeout: 90_000 }, async (t) => {
  const b = await startBrowser();
  t.after(b.shutDown);
  await b.openPage();

  await t.test('Service worker covers exactly the subpath', async () => {
    assert.equal(await b.js('navigator.serviceWorker.ready.then((r) => r.scope)'), b.url);
    await b.waitFor('navigator.serviceWorker.ready.then((r) => r.active.state === "activated")');
  });

  await t.test('With the server switched off', async () => {
    await b.stopServer();
    await b.send('Network.clearBrowserCache');
    await b.openPage('?fresh=1');
    await b.choose('start', 'eingang');
    await b.choose('target', 'okapi');
    assert.match(await b.text('result'), /Min\./);
    await b.waitFor("!document.getElementById('animal-info').hidden");
    await b.click('animal-info');
    assert.match(await b.text('list-content'), /Wusstest du/);
    await b.click('list-close');
    await b.click('panel-open');
    for (const d of ['privacy', 'imprint']) {
      assert.equal(await b.js(`fetch('./${d}.html').then((r) => r.ok)`), true);
      assert.ok(await b.js(`document.querySelector('#legal a[href="./${d}.html"]').offsetHeight > 0`));
    }
  });

  await t.test('Notice about a new version, switch only after a click', async () => {
    await b.startServer();
    await b.editFile('index.html', (s) => s.replace('<title>', '<title>V2 '));
    await b.editFile('sw.js', (s) => s.replace(/PREFIX \+ '.*?'/, "PREFIX + 'v2'"));
    await b.openPage();
    await b.waitFor("!document.getElementById('update').hidden");
    assert.doesNotMatch(await b.js('document.title'), /^V2/);
    await b.click('update-load');
    await b.waitFor("document.title.startsWith('V2')");
    assert.deepEqual(await b.js('caches.keys()'), ['zoopfad-v2']);
    assert.deepEqual(b.errors(), []);
  });
});
