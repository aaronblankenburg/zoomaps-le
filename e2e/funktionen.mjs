import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Termine, Nähe, Tour, Wegtext, Kontrast, Englisch', { timeout: 240_000 }, async (t) => {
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
    assert.match(await b.text('plan-text'), /^\d+ Min\. · (\d,\d km|\d+ m)\s+Nur Gehzeit, bis zum Ausgang[^]*schließt heute um 17 Uhr\. Zum Anschauen bleiben etwa \d Std\./);
    assert.equal((await schilder('halt')).length, 5);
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
    assert.equal((await schilder('halt')).length, 5);
    await b.klick('los');
    assert.match(await b.text('tour'), /Ziel 2 von 4/);
    await b.oeffne('?neu=1');
    assert.match(await b.text('tour'), /Ziel 2 von 4[^]*Zurück zur Tour/);
    await b.klick('tour-weiter');
    await b.klick('tour-weiter');
    await b.klick('tour-weiter');
    assert.match(await b.text('tour'), /Ziel 4 von 4[^]*Gesehen, weiter/);
    await b.klick('tour-weiter');
    assert.match(await b.text('tour'), /Zum Ausgang\s*Tour beenden/);
    await b.klick('tour-auf');
    await b.js("document.querySelector('#liste-inhalt .neben').click()");
    await b.klick('liste-zu');
    assert.deepEqual(await b.js("['tour', 'merkliste'].filter((k) => k in JSON.parse(localStorage.zoopfad ?? '{}'))"), []);
    assert.ok(await b.js("document.getElementById('tour').hidden"));
  });

  await t.test('Tour: Besuchtes hakt sich ab, neu geplant wird nur, was fehlt', async () => {
    const an = () => b.js("[...document.querySelectorAll('#liste-inhalt input:checked')].map((k) => k.value).sort()");
    const reihe = () => b.js("JSON.parse(localStorage.zoopfad).tour.halte.map((h) => h[0])");
    await b.klick('tour-auf');
    for (const id of ['okapi', 'koala', 'ozelot', 'riesenotter']) await b.js(`document.querySelector('#liste-inhalt input[value="${id}"]').click()`);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    await b.klick('plan-los');
    const folge = await reihe();
    await b.klick('los');
    await b.klick('tour-auf');
    assert.deepEqual(await an(), folge.slice(1, 4).sort());
    assert.match(await b.js(`document.querySelector('#liste-inhalt input[value="${folge[0]}"]').closest('label').innerText`), /heute gesehen/);
    // Vorspringen zum dritten Halt: Der übersprungene zweite bleibt angekreuzt und gilt nicht als gesehen.
    await b.js("document.querySelectorAll('#liste-inhalt ul')[0].querySelectorAll('button')[2].click()");
    await b.klick('los');
    await b.weiter('?halb');
    await b.klick('tour-auf');
    assert.deepEqual(await an(), [folge[1], folge[3]].sort());
    assert.deepEqual(await b.js("[...document.querySelectorAll('#liste-inhalt ul')[0].children].map((x) => /gesehen/.test(x.innerText))"), [true, false, true, false, false]);
    // Eines doch noch einmal ansehen, dann neu planen.
    await b.js(`document.querySelector('#liste-inhalt input[value="${folge[0]}"]').click()`);
    assert.match(await b.js("document.querySelector('#liste-inhalt .haupt').innerText"), /neu planen \(3\)/);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    assert.deepEqual((await reihe()).sort(), ['ausgang', folge[0], folge[1], folge[3]].sort());
    await b.klick('plan-aendern');
    await b.js("document.querySelector('#liste-inhalt .neben').click()");
    await b.klick('liste-zu');
    assert.deepEqual(await b.js("['tour', 'merkliste', 'gesehen'].filter((k) => k in JSON.parse(localStorage.zoopfad ?? '{}'))"), []);
    await b.oeffne('?neu=1b');
  });
  await t.test('Tour: „Gesehen, weiter“ startet am Standort, ohne GPS genau an der alten Endmarke', async () => {
    const recht = (setting) => b.sende('Browser.setPermission', { permission: { name: 'geolocation' }, setting, origin: b.herkunft });
    // Lage einer Marke in der Gesamtansicht ab der Kartenmitte. Die Leiste darunter ist je nach Text verschieden hoch.
    const lage = async (m) => {
      const wo = () => b.js(`(() => { const r = document.querySelector('.marke.${m}').getBoundingClientRect(); return [r.x + r.width / 2, ${m === 'ziel' ? 'r.bottom' : 'r.y + r.height / 2'} - document.getElementById('karte').offsetHeight / 2]; })()`);
      // Auch wenn der Knopf verborgen ist: Eine lange Route zeigt fast den ganzen Zoo, aber in anderer Größe.
      await b.klick('uebersicht');
      // Erst wenn die Gesamtansicht erreicht ist und die Karte steht.
      for (let i = 0, alt = '', ruhig = 0; i < 80 && ruhig < 4; i++) {
        if (!await b.js("document.getElementById('uebersicht').hidden")) await b.klick('uebersicht');
        await new Promise((ok) => setTimeout(ok, 150));
        const neu = `${await wo()}`;
        ruhig = neu === alt && await b.js("document.getElementById('uebersicht').hidden") ? ruhig + 1 : 0;
        alt = neu;
      }
      return wo();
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
    // Zwei der drei sind schon gesehen und damit abgehakt: noch einmal ankreuzen.
    for (const id of ['giraffe', 'asiatischer-elefant', 'okapi']) await b.js(`(() => { const k = document.querySelector('#liste-inhalt input[value="${id}"]'); if (!k.checked) k.click(); })()`);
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

  await t.test('Tour mit Terminen und Ausgang', async () => {
    await b.stelleUhr('2026-12-27T10:20:00+01:00');
    await b.oeffne('?neu=t');
    await b.klick('tour-auf');
    assert.match(await b.js("document.querySelector('input[value=riesenotter]').closest('label').innerText"), /Fütterung oder Kommentierung: 11:00, 14:00/);
    for (const id of ['riesenotter', 'okapi', 'schuppentier', 'kalifornischer-seeloewe']) await b.js(`document.querySelector('#liste-inhalt input[value="${id}"]').click()`);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    const reihe = () => schilder('halt');
    assert.match((await reihe()).at(-1), /Ausgang/);
    await b.klick('mit-terminen');
    const text = await b.text('plan-text');
    assert.match(text, /Termine: 10:30 Felsentribüne, 11:00 Riesenotter, 13:15 Schuppentier\./);
    assert.match(text, /Fertig gegen 1[3-5]:\d\d, der Zoo schließt um 17 Uhr/);
    assert.ok((await reihe()).some((x) => /Felsentribüne, Kalifornischer Seelöwe/.test(x)));
    // Ohne Haken endet die Tour beim letzten Tier.
    await b.klick('zum-ausgang');
    assert.ok(!(await reihe()).some((x) => /Ausgang/.test(x)));
    await b.klick('zum-ausgang');
    await b.klick('plan-los');
    assert.match(await b.text('kompakt'), /10:30 Kommentierung · 1\/4 Felsentribüne/);
  });

  await t.test('App vom System geschlossen: alles wie vorher, am nächsten Tag leer', async () => {
    await b.klick('los');
    await b.js(`document.querySelector('[data-gruppe^="Toil"]').click()`);
    const sieht = () => b.js("[document.getElementById('kompakt').innerText, document.getElementById('start').innerText, document.querySelector('[data-gruppe^=Toil]').ariaPressed].join('|')");
    const vorher = await sieht();
    assert.match(vorher, /2\/4/);
    await b.weiter('?wieder');
    assert.equal(await sieht(), vorher);
    // Ohne Tour: Ziel und verschobener Ausschnitt.
    await b.klick('neu-anfangen');
    await b.bis("!!document.querySelector('#karte canvas') && !document.getElementById('wohin').hidden && document.getElementById('lage').hidden");
    await b.waehle('start', 'koala');
    await b.waehle('ziel', 'okapi');
    await new Promise((ok) => setTimeout(ok, 1500));
    await b.ziehe([150, 400], [40, -120]);
    await new Promise((ok) => setTimeout(ok, 1200));
    const sicht = () => b.js("JSON.stringify(JSON.parse(localStorage.zoopfad).stand.sicht.map((x) => x.toFixed(4)))");
    const alt = await sicht();
    await b.weiter('?wieder2');
    await new Promise((ok) => setTimeout(ok, 1500));
    assert.match(await b.text('ziel'), /Okapi/);
    assert.equal(await sicht(), alt);
    await b.stelleUhr('2026-12-28T09:30:00+01:00');
    // Die App lief über Nacht im Hintergrund weiter und wird morgens wieder geöffnet.
    await b.js(`window.gestern = true; Date.now = () => ${Date.parse('2026-12-28T09:30:00+01:00')}; document.querySelector('[data-gruppe^="Toil"]').click(); document.dispatchEvent(new Event('visibilitychange'))`);
    await b.bis("!window.gestern && !!document.querySelector('#karte canvas')");
    assert.ok(await sichtbar('wohin'));
    assert.deepEqual(await b.js("['tour', 'merkliste', 'stand', 'tag'].filter((k) => k in JSON.parse(localStorage.zoopfad ?? '{}'))"), []);
    await b.klick('zum-ausgang'); await b.klick('zum-ausgang');
    await b.js("localStorage.clear()");
    await b.stelleUhr('2026-12-26T14:05:00+01:00');
    await b.oeffne('?neu=8');
  });

  await t.test('Tour führt zu dem Blickpunkt, mit dem die ganze Strecke am kürzesten ist', async () => {
    const meter = async () => Number((await b.text('ergebnis')).match(/(\d+) m\b/)[1]);
    await b.oeffne('?neu=b1');
    await b.js('localStorage.clear()');
    await b.weiter('?neu=b2');
    // Einzeln geht es zum nächsten Blickpunkt.
    await b.waehle('start', 'haupteingang');
    await b.waehle('ziel', 'bonobo');
    const einzeln = await meter();
    // Mit der Giraffe danach lohnt sich ein weiter entfernter.
    await b.klick('tour-auf');
    for (const id of ['bonobo', 'giraffe']) await b.js(`document.querySelector('#liste-inhalt input[value="${id}"]').click()`);
    await b.js("document.querySelector('#liste-inhalt .haupt').click()");
    await b.klick('plan-los');
    assert.match(await b.text('kompakt'), /1\/2 Bonobo/);
    assert.ok(await meter() > einzeln + 100, `${await meter()} ${einzeln}`);
    await b.js('localStorage.clear()');
    await b.weiter('?neu=b3');
  });

  await t.test('Ich-Perspektive: dreht und neigt sich mit dem Handy, ohne Kompass mit der Route', async () => {
    await b.waehle('start', 'haupteingang');
    await b.waehle('ziel', 'okapi');
    await b.klick('perspektive');
    await b.bis("!document.getElementById('ich-hinweis').hidden");
    assert.match(await b.text('ich-hinweis'), /Kein Kompass/);
    assert.ok(!await sichtbar('leiste'));
    const lage = (a, be) => b.js(`dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: ${a}, beta: ${be}, gamma: 0, absolute: true }))`);
    const karte = () => b.js("document.getElementById('karte').dataset.blick?.split(',').map(Number)");
    const bis = async (richtung, neigung) => { for (let i = 0; i < 40; i++) { await lage(360 - richtung, neigung[0]); await new Promise((ok) => setTimeout(ok, 80)); const [r, n] = await karte(); if (Math.abs(((r - richtung + 540) % 360) - 180) < 3 && Math.abs(n - neigung[1]) < 3) return; } assert.fail(`${await karte()}`); };
    await bis(90, [45, 56]);
    await bis(300, [0, 0]);
    assert.doesNotMatch(await b.text('ich-hinweis'), /Kompass/);
    await b.klick('perspektive');
    await b.bis("document.getElementById('karte').dataset.blick === undefined");
    assert.ok(await sichtbar('leiste'));
  });

  await t.test('Untere Leiste bleibt im Bild: verschobene Seite, Tastatur, Drehen, falsche Höhe', async () => {
    const drin = () => b.js("(() => { const r = document.getElementById('kompakt').getBoundingClientRect(); return r.height > 55 && r.bottom <= visualViewport.height + 1 && r.top >= 0; })()");
    const groesse = (width, height) => b.sende('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
    for (const [w, h] of [[390, 780], [390, 420], [390, 780], [780, 360], [390, 700], [390, 780]]) { await groesse(w, h); await new Promise((ok) => setTimeout(ok, 250)); assert.ok(await drin(), `${w}x${h}`); }
    // Seite höher als der Bildschirm und verschoben, wie nach einer Tastatur auf iOS.
    await b.js("document.documentElement.style.overflow = document.body.style.overflow = 'visible'; document.body.style.height = '1500px'; scrollTo(0, 300)");
    await b.klick('ziel');
    await b.klick('suche-zu');
    await new Promise((ok) => setTimeout(ok, 800));
    assert.equal(await b.js('scrollY'), 0);
    assert.ok(await drin());
    await b.oeffne('?neu=9');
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
