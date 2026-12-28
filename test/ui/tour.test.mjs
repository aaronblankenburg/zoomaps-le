import test from 'node:test';
import assert from 'node:assert/strict';
import { INSIDE, openPage } from '../support/app.mjs';

const p = await openPage().start();
const tick = (...ids) => { for (const id of ids) { const e = p.$('list-content').querySelector(`input[value="${id}"]`); p.check(e, !e.checked); } };
const ticked = () => [...p.$('list-content').querySelectorAll('input')].filter((e) => e.hasAttribute('checked')).map((e) => e.value).sort();
const primary = () => p.$('list-content').querySelector('button.primary');
const signs = () => [...p.map.box.querySelectorAll('.sign.stop')].map((e) => e.getAttribute('aria-label'));

test('Nearby asks for a position first, then sorts by walking time', () => {
  p.click('nearby-open');
  assert.match(p.text('list-content'), /Dein Standort wird gesucht/);
  p.gps();
  assert.match(p.text('list-content'), /Gehzeit ab Mein Standort/);
  const minutes = [...p.$('list-content').querySelector('ul').querySelectorAll('small')].map((e) => parseInt(e.textContent, 10));
  assert.equal(minutes.length, 6);
  assert.deepEqual(minutes, minutes.toSorted((a, b) => a - b));
  const first = p.$('list-content').querySelector('button.row');
  first.click();
  assert.equal(p.$('list').open, false);
  assert.match(p.text('summary'), /Min\.|schon da/);
  p.click('clear-target');
});

test('Day plan: ongoing, next, later and past, a tap leads there', () => {
  p.setTime('2026-10-06T10:20:00+02:00'); p.wait(10_000);
  p.click('now');
  assert.match(p.text('list-content'), /Gerade begonnen.*Elefantenbaden.*Als Nächstes.*Panoramabecken.*Später.*Vorbei.*Pinguine/);
  assert.match(p.text('list-content'), /in 10 Min\./);
  assert.match(p.text('list-content'), /in \d Std\. \d+ Min\./);
  assert.ok(p.$('list-content').querySelectorAll('.past').length >= 1);
  p.click(p.button('list-content', 'Riesenotter'));
  assert.match(p.text('summary'), /Riesenotter/);
  p.click('clear-target');
  p.setTime('2026-10-06T19:00:00+02:00');
  p.click('now');
  assert.match(p.text('list-content'), /Für heute sind alle Termine vorbei/);
  p.click('list-close');
  p.setTime('2026-10-06T09:30:00+02:00'); p.wait(10_000);
});

test('Signs of the sessions on the map open the card', () => {
  const sign = [...p.map.box.querySelectorAll('.sign.next')][0];
  assert.match(sign.getAttribute('aria-label'), /^10:00, Pinguine, Kommentierung, Pinguinküste$/);
  sign.click();
  assert.equal(p.text('card-name'), 'Humboldtpinguin');
  p.click('card-close');
});

test('Ticking animals: alphabetical per zone, saved, button counts the stops', () => {
  p.click('tour-open');
  assert.equal(primary().disabled, true);
  const names = [...p.$('list-content').querySelectorAll('ul')][0].querySelectorAll('span');
  const zone = [...names].map((e) => e.firstChild.textContent);
  assert.deepEqual(zone, zone.toSorted((a, b) => a.localeCompare(b, 'de')));
  tick('loewe', 'koala', 'humboldtpinguin', 'pudu', 'truthahngeier');
  assert.deepEqual(ticked(), ['humboldtpinguin', 'koala', 'loewe', 'pudu', 'truthahngeier']);
  assert.equal(primary().textContent, 'Tour planen (4)', 'animals with the same viewpoint are one stop');
  assert.equal(p.saved().wishlist.length, 5);
});

test('Preview: whole track, walking time, time until closing, signs in order', () => {
  p.click(primary());
  assert.equal(p.$('plan').hidden, false);
  assert.match(p.text('plan-text'), /^\d+ Min\. · \d,\d km/);
  assert.match(p.text('plan-text'), /Nur Gehzeit, bis zum Ausgang/);
  assert.match(p.text('plan-text'), /Der Zoo schließt heute um 18 Uhr\. Zum Anschauen bleiben etwa \d+ Std\./);
  assert.equal(p.text('plan-start'), 'ab Mein Standort');
  assert.equal(signs().length, 5, 'four stops and the exit');
  assert.match(signs().at(-1), /Ausgang Spät$/);
  assert.equal(p.saved().tour.preview, true);
});

test('Preview without the exit names the way there', () => {
  p.check('to-exit', false);
  assert.match(p.text('plan-text'), /Nur Gehzeit, dazu \d+ Min\. zum Ausgang/);
  assert.equal(signs().length, 4);
  p.check('to-exit', true);
});

test('Preview with sessions: clock times and waiting', () => {
  p.check('with-sessions', true);
  assert.match(p.text('plan-text'), /Termine: 1?\d:\d\d /);
  assert.match(p.text('plan-text'), /Fertig gegen 1\d:\d\d, der Zoo schließt um 18 Uhr/);
  p.click('plan-edit');
  assert.match(p.text('list-content'), /Deine Reihenfolge.*gegen \d+:\d\d/);
  assert.match(p.text('list-content'), /Mit Terminen rechnet die App/);
  assert.match(primary().textContent, /^Tour neu planen/);
  p.click('list-close');
});

test('A venue away from the enclosure becomes the stop', () => {
  p.click('tour-open');
  tick('kalifornischer-seeloewe');
  p.click(primary());
  assert.ok(signs().some((s) => /Felsentribüne, Kalifornischer Seelöwe/.test(s)), signs().join('; '));
  p.click('tour-open');
  tick('kalifornischer-seeloewe');
  p.click(primary());
  p.check('with-sessions', false);
});

test('On tour: stop by stop, visited ones are unticked and marked', () => {
  p.click('plan-go');
  assert.equal(p.$('plan').hidden, true);
  assert.match(p.text('summary'), /1\/4 /);
  assert.equal(p.text('go'), 'Gesehen, weiter');
  assert.match(p.text('tour'), /Ziel 1 von 4/);
  const before = p.saved().wishlist.length;
  p.click('go');
  assert.match(p.text('summary'), /2\/4 /);
  assert.ok(p.saved().wishlist.length < before);
  assert.ok(p.saved().seen.length > 0);
  assert.equal(p.map.box.querySelectorAll('.sign.seen').length, 1);
  p.click('tour-open');
  assert.match(p.text('list-content'), /gesehen.*nächstes Ziel/);
  assert.match(p.text('list-content'), /heute gesehen/);
  p.click('list-close');
});

test('A detour to another target keeps the tour', () => {
  p.choose('target', 'Nächste Toilette');
  assert.equal(p.text('go'), 'Zurück zur Tour');
  p.click('go');
  assert.match(p.text('summary'), /2\/4 /);
});

test('Tapping a sign or a row jumps to that stop', () => {
  p.map.box.querySelectorAll('.sign.stop')[3].click();
  assert.match(p.text('summary'), /4\/4 /);
  p.click('tour-open');
  p.click(p.$('list-content').querySelectorAll('button.row')[2]);
  assert.match(p.text('summary'), /3\/4 /);
});

test('Without GPS the next stop begins at the last end point', () => {
  p.choose('start', 'Eingang');
  p.gps(INSIDE, 300);
  p.click('go');
  assert.match(p.text('summary'), /4\/4 /);
  assert.equal(p.saved().snapshot.provisional, true);
  assert.equal(p.saved().snapshot.startPoint.length, 2);
  p.gps();
  assert.equal(p.text('start'), 'StartMein Standort', 'the next good position takes over');
});

test('Too late: the rest of the tour cannot be done before closing', () => {
  p.setTime('2026-10-06T17:57:00+02:00'); p.gps();
  assert.match(p.text('result'), /Der ganze Rest der Tour ist bis 18 Uhr nicht mehr zu schaffen/);
  assert.match(p.text('summary'), /Tour bis 18 Uhr nicht zu schaffen/);
  p.setTime('2026-10-06T11:00:00+02:00'); p.gps();
});

test('Last stops: exit, then the tour ends', () => {
  p.click('go');
  assert.match(p.text('summary'), /Zum Ausgang/);
  assert.equal(p.text('go'), 'Tour beenden');
  p.click('go');
  assert.equal(p.saved().tour, undefined);
  assert.equal(p.$('tour').hidden, true);
  p.click('clear-target');
});

test('Planning after closing time counts from tomorrow, tight plans warn', () => {
  p.click('tour-open');
  p.click(p.button('list-content', 'Auswahl löschen'));
  assert.equal(p.saved().wishlist, undefined);
  tick('loewe', 'zebra');
  p.setTime('2026-10-06T18:30:00+02:00');
  p.click(primary());
  assert.match(p.text('plan-text'), /Morgen ist von 9 bis 18 Uhr geöffnet/);
  p.setTime('2026-10-07T07:30:00+02:00'); p.wait(10_000);
  assert.match(p.text('plan-text'), /hat heute von 9 bis 18 Uhr geöffnet/);
  p.setTime('2026-10-07T17:35:00+02:00'); p.wait(10_000);
  assert.match(p.text('plan-text'), /Das wird knapp|nicht zu schaffen/);
  assert.ok(p.$('plan-text').querySelector('.warning'));
  p.setTime('2026-10-07T17:55:00+02:00'); p.wait(10_000);
  assert.match(p.text('plan-text'), /nicht zu schaffen: Selbst ohne Anschauen fehlen etwa/);
});

test('With a planned tour another target offers the way back, closing discards it', () => {
  p.choose('target', 'Koala');
  assert.match(p.text('tour'), /Deine Tour ist geplant\. ?Zurück zur Tour/);
  p.click('tour-next');
  assert.equal(p.$('plan').hidden, false);
  p.click('plan-start');
  p.click(p.button('hits', 'Eingang'));
  assert.equal(p.text('plan-start'), 'ab Eingang');
  p.click('plan-close');
  assert.equal(p.$('plan').hidden, true);
  assert.equal(p.saved().tour, undefined);
});

test('More stops than can be ordered: the button is off and says why', () => {
  p.click('tour-shortcut');
  const ids = [...p.$('list-content').querySelectorAll('input')].map((e) => e.value);
  tick(...ids.filter((id) => !ticked().includes(id)).slice(0, 34));
  assert.match(p.text('list-content'), /Höchstens 25 Ziele auf einmal/);
  assert.equal(primary().disabled, true);
});
