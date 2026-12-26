import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Termine, Nähe, Tour, Wegtext, Kontrast, Englisch', { timeout: 150_000 }, async (t) => {
  const b = await starte();
  t.after(b.beende);
  const liste = () => b.text('liste-inhalt');
  const schilder = (k) => b.js(`[...document.querySelectorAll('.schild.${k}')].map((x) => x.ariaLabel)`);
  const sichtbar = (id) => b.js(`document.getElementById('${id}').checkVisibility()`);
  const zeile = (s) => b.js(`[...document.querySelectorAll('#liste-inhalt button.zeile')].find((x) => x.innerText.includes('${s}')).click()`);

  await t.test('Ohne eigene Auswahl wird nichts gespeichert', async () => {
    await b.oeffne();
    assert.equal(await b.js('localStorage.length'), 0);
    assert.match(await b.text('jetzt'), /Fütterungen & Kommentierungen\s+Für heute vorbei/);
    assert.deepEqual(await schilder('naechste'), []);
  });

  await t.test('Termine zur jetzigen Zeit auf der Karte und in der Liste', async () => {
    await b.stelleUhr('2026-12-26T14:05:00+01:00');
    await b.oeffne();
    await b.bis("document.querySelectorAll('.schild').length === 5");
    assert.deepEqual((await schilder('laeuft')).sort(), ['Jetzt, Afrikanische Raubtiere, Kommentierung, Löwensavanne', 'Jetzt, Riesenotter, Fütterung + Kommentierung, Gondwanaland']);
    assert.deepEqual((await schilder('naechste')).sort(), ['14:30, Pinguine, Kommentierung, Pinguinküste', '14:30, Schabrackentapir, Kommentierung, Gondwanaland']);
    assert.match(await b.text('jetzt'), /Termine jetzt: Afrikanische Raubtiere, Riesenotter\s+14:30 Schabrackentapir, Pinguine/);
    assert.ok(await b.js("document.getElementById('jetzt').getBoundingClientRect().right <= innerWidth"));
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
    // „Tour planen“ ist an jeder Stelle der Liste zu sehen und zu treffen.
    for (const hoch of [0, 900, 1e6]) assert.ok(await b.js(`(() => { document.getElementById('liste-inhalt').scrollTop = ${hoch}; const k = document.querySelector('#liste-inhalt .haupt'), r = k.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === k; })()`), `${hoch}`);
    assert.match(await b.js("document.querySelector('#liste-inhalt .haupt').innerText"), /Tour planen \(4\)/);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    // Vorschau um 14:05: ganze Strecke, Gehzeit, Länge und Schließzeit am 26. Dezember.
    assert.ok(await sichtbar('plan') && !await sichtbar('kompakt'));
    assert.match(await b.text('plan-text'), /^\d+ Min\. · (\d,\d km|\d+ m)\s+Nur Gehzeit, dazu \d+ Min\. zum Ausgang[^]*schließt heute um 17 Uhr\. Zum Anschauen bleiben etwa \d Std\./);
    assert.equal((await schilder('halt')).length, 4);
    assert.ok(await b.js("!!document.querySelector('.marke.start') && !document.querySelector('.marke.ziel')"));
    assert.ok(await b.js("document.getElementById('plan-start').getBoundingClientRect().right < innerWidth - 5"));
    // Auch die Vorschau lässt der Karte Platz, und Terminschilder verdecken die Strecke nicht.
    assert.ok(await b.js("document.getElementById('karte').offsetHeight / innerHeight") > 0.7);
    assert.equal((await schilder('laeuft')).length, 0);
    // Anderer Start, danach Neuladen: Die Vorschau bleibt.
    const vorher = await b.text('plan-text');
    await b.waehle('start', 'giraffe');
    assert.match(await b.text('plan-start'), /Giraffe/);
    assert.notEqual(await b.text('plan-text'), vorher);
    // Tier antippen und zurück.
    await b.waehle('ziel', 'zebra');
    assert.ok(!await sichtbar('plan'));
    await b.klick('los');
    assert.ok(await sichtbar('plan'));
    await b.klick('plan-los');
    assert.match(await b.text('kompakt'), /1\/4[^]*Gesehen, weiter/);
    assert.match(await b.text('tour'), /Ziel 1 von 4/);
    assert.ok(await b.js("!!document.querySelector('#tour .abzeichen')"));
    assert.equal((await schilder('halt')).length, 4);
    await b.klick('los');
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

  await t.test('Tour: „Gesehen, weiter“ startet am Standort, ohne GPS genau an der alten Endmarke', async () => {
    const recht = (setting) => b.sende('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: b.herkunft });
    // Lage einer Marke in der Gesamtansicht, dort sind Schritte vergleichbar.
    const lage = async (m) => {
      await b.js("document.getElementById('uebersicht').click()");
      await new Promise((ok) => setTimeout(ok, 900));
      return b.js(`(() => { const r = document.querySelector('.marke.${m}').getBoundingClientRect(); return [r.x + r.width / 2, ${m === 'ziel' ? 'r.bottom' : 'r.y + r.height / 2'}]; })()`);
    };
    await recht('denied');
    await b.oeffne('?neu=4');
    // Beide haben mehrere, weit auseinander liegende Sichtpunkte.
    await b.klick('tour-auf');
    for (const id of ['giraffe', 'asiatischer-elefant', 'okapi']) await b.js(`document.querySelector('#liste-inhalt input[value="${id}"]').click()`);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    await b.klick('plan-los');
    for (let i = 0; i < 2; i++) {
      const ende = await lage('ziel');
      await b.klick('los');
      const start = await lage('start');
      assert.ok(Math.hypot(ende[0] - start[0], ende[1] - start[1]) < 3, `${ende} | ${start}`);
      assert.match(await b.text('start'), /Elefant|Giraffe|Okapi/);
      assert.ok(await b.js("document.getElementById('meldung').hidden"));
    }
    // Mit GPS zählt der Standort, auch wenn der Start vorher von Hand gewählt war.
    await recht('granted');
    await b.sende('Emulation.setGeolocationOverride', { latitude: 51.3505, longitude: 12.3683, accuracy: 10 });
    await b.oeffne('?neu=5');
    await b.bis("!!document.querySelector('.marke.ich')");
    await b.klick('tour-auf');
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    await b.klick('plan-los');
    await b.waehle('start', 'koala');
    assert.match(await b.text('start'), /Koala/);
    await b.klick('los');
    assert.match(await b.text('start'), /Mein Standort/);
    assert.match(await b.text('kompakt'), /2\/3/);
    // Standort zu ungenau: Endmarke. Wieder genau: Standort.
    await b.sende('Emulation.setGeolocationOverride', { latitude: 51.3505, longitude: 12.3683, accuracy: 150 });
    await b.bis("document.getElementById('meldung').innerText.includes('150 m genau')");
    await b.klick('los');
    assert.match(await b.text('start'), /Elefant|Giraffe|Okapi/);
    await b.sende('Emulation.setGeolocationOverride', { latitude: 51.3506, longitude: 12.3684, accuracy: 8 });
    await b.bis("document.getElementById('start').innerText.includes('Mein Standort')");
    await b.klick('tour-auf');
    await b.js("document.querySelector('#liste-inhalt .neben').click()");
    await b.klick('liste-zu');
    await recht('denied');
    await b.oeffne('?neu=6');
  });

  await t.test('Tour gegen die Öffnungszeit: knapp, nicht zu schaffen, schon zu, unterwegs', async () => {
    const um = async (zeit, passt) => {
      await b.stelleUhr(zeit);
      await b.oeffne(`?neu=${encodeURIComponent(zeit)}`);
      if (await b.js("document.getElementById('plan').hidden")) {
        await b.klick('tour-auf');
        for (const id of ['okapi', 'koala', 'ozelot', 'capybara', 'schuppentier']) await b.js(`(() => { const k = document.querySelector('#liste-inhalt input[value="${id}"]'); if (!k.checked) k.click(); })()`);
        await b.js("document.querySelector('#liste-inhalt .haupt').click()");
      }
      await b.waehle('start', 'haupteingang');
      assert.match(await b.text('plan-text'), passt, zeit);
    };
    await um('2026-12-30T12:00:00+01:00', /schließt heute um 17 Uhr\. Zum Anschauen/);
    await um('2026-12-30T16:10:00+01:00', /17 Uhr\. Das (wird knapp|ist nicht)/);
    await um('2026-12-31T14:50:00+01:00', /15 Uhr\. Das ist nicht zu schaffen: Selbst ohne Anschauen fehlen etwa/);
    assert.ok(await b.js("!!document.querySelector('#plan-text .achtung')"));
    await um('2026-12-30T20:00:00+01:00', /für heute geschlossen\. Morgen ist von 9 bis 15 Uhr/);
    await um('2026-07-01T07:00:00+02:00', /heute von 9 bis 19 Uhr/);
    await um('2026-12-31T14:50:00+01:00', /nicht zu schaffen/);
    await b.klick('plan-los');
    assert.match(await b.text('kompakt'), /Tour bis 15 Uhr nicht zu schaffen/);
    await b.klick('tour-auf');
    await b.js("document.querySelector('#liste-inhalt .neben').click()");
    await b.klick('liste-zu');
    await b.stelleUhr('2026-12-26T14:05:00+01:00');
    await b.oeffne('?neu=7');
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
