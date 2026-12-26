import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Offline und neue Version', { timeout: 90_000 }, async (t) => {
  const b = await starte();
  t.after(b.beende);
  await b.oeffne();

  await t.test('Service Worker gilt genau für den Unterpfad', async () => {
    assert.equal(await b.js('navigator.serviceWorker.ready.then((r) => r.scope)'), b.url);
    await b.bis('navigator.serviceWorker.ready.then((r) => r.active.state === "activated")');
  });

  await t.test('Bei abgeschaltetem Server', async () => {
    await b.serverAus();
    await b.sende('Network.clearBrowserCache');
    await b.oeffne('?neu=1');
    await b.waehle('start', 'eingang');
    await b.waehle('ziel', 'okapi');
    assert.match(await b.text('ergebnis'), /Min\./);
    await b.klick('feld-auf');
    for (const d of ['datenschutz', 'impressum']) {
      assert.equal(await b.js(`fetch('./${d}.html').then((r) => r.ok)`), true);
      assert.ok(await b.js(`document.querySelector('#recht a[href="./${d}.html"]').offsetHeight > 0`));
    }
  });

  await t.test('Hinweis bei neuer Version, Wechsel erst nach Klick', async () => {
    await b.serverAn();
    await b.schreibe('index.html', (s) => s.replace('<title>', '<title>V2 '));
    await b.schreibe('sw.js', (s) => s.replace(/VORSILBE \+ '.*?'/, "VORSILBE + 'v2'"));
    await b.oeffne();
    await b.bis("!document.getElementById('neu').hidden");
    assert.doesNotMatch(await b.js('document.title'), /^V2/);
    await b.klick('neu-laden');
    await b.bis("document.title.startsWith('V2')");
    assert.deepEqual(await b.js('caches.keys()'), ['zoopfad-v2']);
    assert.deepEqual(b.fehler(), []);
  });
});
