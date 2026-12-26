import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Termine, Nähe, Tour, Wegtext, Kontrast, Englisch', { timeout: 90_000 }, async (t) => {
  const b = await starte();
  t.after(b.beende);
  const liste = () => b.text('liste-inhalt');
  const schilder = (k) => b.js(`[...document.querySelectorAll('.schild.${k}')].map((x) => x.ariaLabel)`);
  const zeile = (s) => b.js(`[...document.querySelectorAll('#liste-inhalt button.zeile')].find((x) => x.innerText.includes('${s}')).click()`);

  await t.test('Ohne eigene Auswahl wird nichts gespeichert', async () => {
    await b.oeffne();
    assert.equal(await b.js('localStorage.length'), 0);
    assert.match(await b.text('jetzt'), /Heute nichts mehr/);
    assert.deepEqual(await schilder('naechste'), []);
  });

  await t.test('Termine zur jetzigen Zeit auf der Karte und in der Liste', async () => {
    await b.stelleUhr('2026-12-26T14:05:00+01:00');
    await b.oeffne();
    await b.bis("document.querySelectorAll('.schild').length === 5");
    assert.deepEqual((await schilder('laeuft')).sort(), ['Jetzt, Afrikanische Raubtiere, Kommentierung, Löwensavanne', 'Jetzt, Riesenotter, Fütterung + Kommentierung, Gondwanaland']);
    assert.deepEqual((await schilder('naechste')).sort(), ['14:30, Pinguine, Kommentierung, Pinguinküste', '14:30, Schabrackentapir, Kommentierung, Gondwanaland']);
    assert.match(await b.text('jetzt'), /Jetzt: Afrikanische Raubtiere, Riesenotter\s+14:30 Schabrackentapir, Pinguine/);
    await b.waehle('start', 'haupteingang');
    await b.klick('jetzt');
    assert.match(await liste(), /Gerade begonnen[^]*Als Nächstes[^]*in 25 Min\. · \d+ Min\. Weg[^]*Später[^]*Vorbei/);
    await zeile('Pinguine');
    assert.match(await b.text('ziel'), /Humboldtpinguin/);
    assert.match(await b.text('ergebnis'), /Heute hier: 14:30 Kommentierung/);
    await b.js("document.querySelector('.schild.laeuft').click()");
    assert.match(await b.text('ziel'), /Löwe|Riesenotter/);
  });

  await t.test('In der Nähe, nach Gehzeit sortiert', async () => {
    await b.klick('naehe-auf');
    const min = [...(await liste()).split('Toiletten')[0].matchAll(/(\d+) Min\. Weg/g)].map((m) => Number(m[1]));
    assert.equal(min.length, 6);
    assert.deepEqual(min, min.toSorted((x, y) => x - y));
    await b.klick('liste-zu');
  });

  await t.test('Weg als Text', async () => {
    await b.waehle('ziel', 'okapi');
    await b.klick('wegtext');
    assert.match(await liste(), /Gehe \d+ m nach [^]*abbiegen[^]*Du bist am Ziel: Okapi/);
    await b.klick('liste-zu');
  });

  await t.test('Tour: planen, weiter, Neuladen, löschen', async () => {
    await b.klick('tour-auf');
    for (const id of ['okapi', 'koala', 'ozelot', 'riesenotter']) await b.js(`document.querySelector('#liste-inhalt input[value="${id}"]').click()`);
    assert.ok(await b.js("[...document.querySelectorAll('#liste-inhalt label')].every((l) => l.querySelector('.abzeichen'))"));
    assert.ok(await b.js("document.querySelector('input[value=okapi] + .abzeichen').style.getPropertyValue('--bild') !== ''"));
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    assert.match(await b.text('tour'), /Ziel 1 von 4/);
    assert.ok(await b.js("!!document.querySelector('#tour .abzeichen')"));
    assert.equal((await schilder('halt')).length, 4);
    await b.klick('tour-weiter');
    assert.match(await b.text('tour'), /Ziel 2 von 4/);
    await b.oeffne('?neu=1');
    assert.match(await b.text('tour'), /Ziel 2 von 4[^]*Zurück zur Tour/);
    await b.klick('tour-weiter');
    await b.klick('tour-weiter');
    await b.klick('tour-weiter');
    assert.match(await b.text('tour'), /Ziel 4 von 4[^]*Tour beenden/);
    await b.klick('tour-auf');
    await b.js("document.querySelector('#liste-inhalt .neben').click()");
    await b.klick('liste-zu');
    assert.equal(await b.js('localStorage.length'), 0);
    assert.ok(await b.js("document.getElementById('tour').hidden"));
  });

  await t.test('Hoher Kontrast bleibt nach dem Neuladen', async () => {
    await b.klick('kontrast');
    await b.oeffne('?neu=2');
    assert.ok(await b.js("document.documentElement.classList.contains('kontrast')"));
    await b.klick('kontrast');
  });

  await t.test('Englisch', async () => {
    await b.klick('sprache');
    await b.bis("document.documentElement.lang === 'en' && !!document.querySelector('#karte canvas')");
    await b.waehle('start', 'lion');
    await b.waehle('ziel', 'nearest toi');
    assert.match(await b.text('ergebnis'), /\d+ min/);
    await b.klick('jetzt');
    assert.match(await liste(), /Keeper talk/);
    await b.klick('liste-zu');
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth && document.getElementById("feld").scrollWidth <= innerWidth'));
    assert.deepEqual(b.fremdeAnfragen(), []);
    assert.deepEqual(b.fehler(), []);
  });
});
