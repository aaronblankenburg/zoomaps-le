import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Bedienung im Handyformat', { timeout: 90_000 }, async (t) => {
  const b = await starte();
  t.after(b.beende);
  await b.oeffne();

  await t.test('Suche, Route und Tauschen', async () => {
    await b.klick('start');
    await b.sende('Input.insertText', { text: 'loe' });
    assert.match(await b.text('treffer'), /^Löwe/);
    await b.klick('suche-zu');
    await b.waehle('start', 'löwe');
    await b.waehle('ziel', 'koala');
    const hin = await b.text('ergebnis');
    assert.match(hin, /\d+ Min\.\s+\d+ m/);
    await b.klick('tauschen');
    assert.match(await b.text('start'), /Koala/);
    assert.match(await b.text('ziel'), /Löwe/);
  });

  await t.test('Gondwanaland-Tiere führen zur Halle, Tiere ohne Standort sind gesperrt', async () => {
    await b.waehle('ziel', 'ozelot');
    assert.match(await b.text('ergebnis'), /Min\.[^]*Halle Gondwanaland/);
    await b.klick('ziel');
    assert.equal(await b.js("[...document.querySelectorAll('#treffer button')].find((x) => x.innerText.includes('Standort fehlt')).disabled"), true);
    await b.klick('suche-zu');
  });

  await t.test('Ohne Treppen', async () => {
    await b.waehle('ziel', 'elefant');
    await b.klick('ohne-treppen');
    assert.match(await b.text('ergebnis'), /Min\./);
    assert.doesNotMatch(await b.text('ergebnis'), /über Treppen/);
    await b.klick('ohne-treppen');
  });

  const recht = (setting) => b.sende('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: b.herkunft });
  const ort = (latitude, longitude, accuracy) => b.sende('Emulation.setGeolocationOverride', { latitude, longitude, accuracy });
  const gps = async () => { await b.klick('start'); await b.js("document.querySelector('.gps button').click()"); };
  const meldung = (s) => b.bis(`document.getElementById('meldung').innerText.includes('${s}')`);

  await t.test('GPS: verweigert, außerhalb, ungenau, gut', async () => {
    await recht('denied');
    await gps();
    await meldung('nicht erlaubt');
    await recht('granted');
    await ort(51.34, 12.38, 10);
    await gps();
    await meldung('nicht im Zoo');
    await ort(51.3505, 12.3683, 85);
    await gps();
    await meldung('85 m genau');
    await ort(51.3505, 12.3683, 14);
    await b.bis("document.getElementById('meldung').hidden && document.getElementById('ergebnis').innerText.includes('Min.')");
  });

  await t.test('Pflichthinweise, keine Dritten, keine Cookies, keine Fehler', async () => {
    assert.equal(await b.js("document.querySelector('#quelle a').href"), 'https://www.openstreetmap.org/copyright');
    assert.ok(await b.js("document.getElementById('quelle').checkVisibility() && document.getElementById('inoffiziell').checkVisibility()"));
    assert.deepEqual(b.fremdeAnfragen(), []);
    assert.equal(await b.js('document.cookie + localStorage.length + sessionStorage.length'), '00');
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth'));
    assert.deepEqual(b.fehler(), []);
  });
});
