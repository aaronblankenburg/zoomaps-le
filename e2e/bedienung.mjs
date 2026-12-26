import test from 'node:test';
import assert from 'node:assert/strict';
import { starte } from './browser.mjs';

test('Bedienung im Handyformat', { timeout: 90_000 }, async (t) => {
  const b = await starte();
  t.after(b.beende);
  await b.oeffne();

  const anteil = () => b.js("document.getElementById('karte').offsetHeight / innerHeight");
  const sichtbar = (id) => b.js(`document.getElementById('${id}').checkVisibility()`);

  await t.test('Karte füllt den Bildschirm, Bedienfeld und Orte klappen auf und zu', async () => {
    assert.ok(await anteil() > 0.9, `${await anteil()}`);
    assert.ok(!await sichtbar('voll') && !await sichtbar('gruppen') && !await sichtbar('los') && await sichtbar('wohin'));
    await b.klick('feld-auf');
    assert.ok(await sichtbar('voll') && await sichtbar('inoffiziell') && await sichtbar('recht'));
    assert.ok(await anteil() > 0.9);
    await b.klick('feld-zu');
    assert.ok(!await sichtbar('voll'));
    await b.klick('gruppen-auf');
    assert.ok(await sichtbar('gruppen'));
    await b.klick('gruppen-auf');
    assert.ok(!await sichtbar('gruppen'));
  });

  await t.test('Tier auf der Karte antippen', async () => {
    // Die Abzeichen erscheinen erst nach dem Zeichnen, deshalb mehrere Versuche.
    const bis = async (x, y, fertig) => {
      for (let i = 0; i < 40; i++) {
        await b.tippe(x, y);
        await new Promise((ok) => setTimeout(ok, 150));
        if (await b.js(fertig)) return;
      }
      assert.fail(`Tippen auf ${x},${y} ohne Wirkung: ${await b.text('ziel')}`);
    };
    await bis(...await b.ort('gondwanaland'), "document.getElementById('ziel').innerText.includes('Gondwanaland')");
    // Nur solange beide im selben Gehege stehen und nicht einzeln verschoben wurden.
    const gehege = await b.ort('spitzmaulnashorn,gepard');
    if (!gehege) return;
    await bis(...gehege, "document.getElementById('suche').open");
    assert.deepEqual(await b.js("[...document.querySelectorAll('#treffer button span')].map((x) => x.innerText)"), ['Spitzmaulnashorn', 'Gepard']);
    await b.klick('suche-zu');
  });

  await t.test('Suche, Route und Tauschen', async () => {
    await b.klick('start');
    await b.sende('Input.insertText', { text: 'loe' });
    assert.equal(await b.js("document.querySelector('#treffer button span').innerText"), 'Löwe');
    await b.klick('suche-zu');
    await b.waehle('start', 'löwe');
    await b.waehle('ziel', 'koala');
    assert.match(await b.text('kompakt'), /\d+ Min\. · \d+ m\s+[^]*Koala/);
    assert.ok(await anteil() > 0.85, `${await anteil()}`);
    const hin = await b.text('ergebnis');
    assert.match(hin, /\d+ Min\.\s+\d+ m/);
    await b.klick('tauschen');
    assert.match(await b.text('start'), /Koala/);
    assert.match(await b.text('ziel'), /Löwe/);
  });

  await t.test('Navigation bis zum Tier in Gondwanaland und innerhalb der Halle', async () => {
    const meter = async (von, nach) => {
      await b.waehle('start', von);
      await b.waehle('ziel', nach);
      const t = await b.text('ergebnis');
      assert.match(t, /Min\./);
      return Number(t.match(/(\d+) m\b/)[1]);
    };
    const eingang = await meter('koala', 'gondwanaland');
    assert.ok(await meter('koala', 'ozelot') > eingang + 50);
    assert.match(await b.text('ergebnis'), /Halle Gondwanaland/);
    // Der Rundweg ist eine Einbahn.
    assert.ok(await meter('faultier', 'riesenotter') < await meter('riesenotter', 'faultier'));
    await b.klick('ziel');
    assert.ok(await b.js("[...document.querySelectorAll('#treffer button')].every((x) => x.disabled === x.innerText.includes('Standort fehlt'))"));
    await b.klick('suche-zu');
  });

  await t.test('Orte einblenden, antippen und nächste Toilette', async () => {
    const an = (g) => b.js(`document.querySelector('[data-gruppe="${g}"]').click()`);
    await b.oeffne();
    await an('Essen und Trinken');
    assert.equal(await b.js("document.querySelector('[data-gruppe=\"Essen und Trinken\"]').getAttribute('aria-pressed')"), 'true');
    // Kiwara-Lodge in der Startansicht; sie liegt frei genug, um sie sicher zu treffen.
    const p = await b.ort('kiwara-lodge');
    for (let i = 0; i < 40 && !(await b.text('ziel')).includes('Kiwara-Lodge'); i++) { await b.tippe(...p); await new Promise((ok) => setTimeout(ok, 150)); }
    assert.match(await b.text('ziel'), /Kiwara-Lodge/);
    await an('Essen und Trinken');
    await b.waehle('start', 'koala');
    await b.waehle('ziel', 'nächste toi');
    assert.match(await b.text('ziel'), /Nächste Toilette/);
    const m = Number((await b.text('ergebnis')).match(/(\d+) m\b/)[1]);
    for (const w of ['toilette palm', 'toilette hac', 'toilette am ein']) {
      await b.waehle('ziel', w);
      assert.ok(m <= Number((await b.text('ergebnis')).match(/(\d+) m\b/)[1]), w);
    }
  });

  await t.test('Rollstuhl & Kinderwagen: keine Treppen, Hinweise, nur rollstuhlgerechte WCs', async () => {
    await b.waehle('ziel', 'elefant');
    await b.klick('rollen');
    assert.match(await b.text('ergebnis'), /Min\.[^]*Steigungen sind nicht erfasst/);
    assert.doesNotMatch(await b.text('ergebnis'), /über Treppen/);
    // Am Eingang gibt es ein WC, das im Plan nicht als rollstuhlgerecht steht.
    await b.waehle('start', 'toilette am ein');
    await b.waehle('ziel', 'nächste toi');
    const mit = Number((await b.text('ergebnis')).match(/(\d+) m\b/)?.[1]);
    assert.ok(mit > 20, `${mit}`);
    await b.klick('rollen');
    assert.match(await b.text('ergebnis'), /schon da/);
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

  await t.test('Standort auf der Karte: folgen, loslassen, Ziel entfernen', async () => {
    const mittig = `(() => { const m = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
      const i = document.querySelector('.marke.ich'); if (!i) return false; const [p, k] = [m(i), m(document.getElementById('karte'))]; return Math.hypot(p[0] - k[0], p[1] - k[1]) < 3; })()`;
    const folgt = () => b.js("document.getElementById('ich').getAttribute('aria-pressed')");
    await b.klick('weg');
    assert.ok(await sichtbar('wohin'));
    await b.klick('ich');
    await b.bis(mittig);
    await ort(51.3498, 12.3695, 10);
    await b.bis(mittig);
    assert.equal(await folgt(), 'true');
    await new Promise((ok) => setTimeout(ok, 700));
    await b.ziehe([150, 400], [60, 60]);
    assert.equal(await folgt(), 'false');
    assert.ok(await sichtbar('uebersicht'));
    // Schon freigegeben: Beim nächsten Öffnen ist der Standort gleich da und wird zum Start.
    await b.oeffne('?neu=3');
    await b.bis("!!document.querySelector('.marke.ich')");
    await b.waehle('ziel', 'koala');
    assert.match(await b.text('kompakt'), /\d+ Min\./);
    await b.klick('weg');
  });

  await t.test('„Ganzer Zoo“ bleibt, auch wenn weiter GPS-Meldungen kommen', async () => {
    for (const [name, lat, lon, genau] of [['außerhalb', 51.3, 12.3, 10], ['ungenau', 51.3505, 12.3683, 90], ['im Zoo', 51.3505, 12.3683, 10]]) {
      await ort(lat, lon, genau);
      await b.oeffne(`?neu=${encodeURIComponent(name)}`);
      await b.waehle('start', 'haupteingang');
      await b.waehle('ziel', 'koala');
      await b.bis("!document.getElementById('uebersicht').hidden");
      await new Promise((ok) => setTimeout(ok, 800));
      await b.klick('uebersicht');
      for (let i = 1; i <= 4; i++) { await ort(lat + i / 1e5, lon, genau); await new Promise((ok) => setTimeout(ok, 400)); }
      assert.ok(await b.js("document.getElementById('uebersicht').hidden"), name);
    }
  });

  await t.test('Pflichthinweise, keine Dritten, keine Cookies, keine Fehler', async () => {
    assert.equal(await b.js("document.querySelector('#quelle a').href"), 'https://www.openstreetmap.org/copyright');
    assert.ok(await b.js("document.querySelector('#quelle span').checkVisibility() && document.querySelector('#quelle a').checkVisibility()"));
    assert.deepEqual(b.fremdeAnfragen(), []);
    assert.equal(await b.js('document.cookie + sessionStorage.length'), '0');
    assert.ok(await b.js('document.documentElement.scrollWidth <= innerWidth'));
    assert.deepEqual(b.fehler(), []);
  });
});
