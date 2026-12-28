import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const p = await openPage().start();
const { graph } = await import('../../src/data.ts');
const pressed = (id) => p.$(id).getAttribute('aria-pressed');
const layer = (id) => p.map.getLayer(id);

test('Start page: search line, next session, nothing stored', () => {
  assert.equal(p.$('where-to').hidden, false);
  assert.equal(p.$('summary').hidden, true);
  assert.match(p.text('now'), /Kommentierung in 30 Min\..*10:00 Pinguine/);
  assert.equal(p.saved(), null);
  assert.equal(p.$('map-error').hidden, true);
});

test('Search: grouped without input, by quality with input, message without a hit', () => {
  p.click('start');
  assert.equal(p.$('search').open, true);
  assert.equal(p.text('search-title'), 'Wo startest du?');
  assert.match(p.$('hits').querySelector('li').textContent, /Mein Standort/);
  assert.ok(p.$('hits').querySelectorAll('h3').length > 5);
  p.type('search-input', 'toilette');
  assert.equal(p.button('hits', 'Nächste Toilette'), undefined, 'the nearest toilet is no start');
  p.type('search-input', 'xyzxyz');
  assert.equal(p.text('hits'), 'Nichts mit diesem Namen gefunden.');
  p.click('search-close');
  assert.equal(p.$('search').open, false);
  p.click('target');
  p.type('search-input', 'toilette');
  assert.ok(p.button('hits', 'Nächste Toilette'));
  p.click('search-close');
});

test('Submitting an empty search changes nothing', () => {
  p.choose('target', ' ');
  assert.equal(p.text('target'), 'ZielTier oder Ort wählen');
  p.click('search-close');
});

test('Only a target: the line asks for the start', () => {
  p.choose('target', 'Löwe');
  assert.match(p.text('summary'), /Löwe Start fehlt noch/);
  assert.equal(p.text('go'), 'Route ab hier');
  assert.equal(p.$('go').hidden, false);
});

test('Route: time, length, hint, track on the map, saved for today', async () => {
  p.choose('start', 'Koala');
  assert.match(p.text('result'), /^\d+ Min\. \d+ m Weg als Text.*Heute hier: 14:00 Kommentierung/);
  assert.match(p.text('summary'), /^\d+ Min\. · \d+ m Löwe$/);
  assert.equal(p.$('go').hidden, true);
  await p.settle();
  assert.ok(p.map.sources.route.data.geometry.coordinates.length > 5);
  p.draw();
  assert.equal(p.map.calls.at(-1), 'fitBounds');
  const { snapshot, day } = p.saved();
  assert.deepEqual([snapshot.start, snapshot.target, day], ['koala', 'loewe', '2026-10-06']);
});

test('Directions as text start with a compass direction and end at the target', () => {
  p.click('directions');
  const steps = [...p.$('list-content').querySelectorAll('li')].map((li) => li.textContent);
  assert.match(steps[0], /^Gehe \d+ m nach (Nord|Süd|Ost|West)/);
  assert.equal(steps.at(-1), 'Du bist am Ziel: Löwe.');
  assert.ok(steps.some((s) => /(abbiegen|halten)/.test(s)));
  p.click('list-close');
});

test('Swapping start and target', () => {
  p.click('swap');
  assert.equal(p.text('start'), 'StartLöwe');
  assert.equal(p.text('target'), 'ZielKoala');
});

test('Start and target the same: already there', () => {
  p.choose('start', 'Koala');
  assert.match(p.text('result'), /^Du bist schon da/);
  assert.match(p.text('summary'), /^Du bist schon da/);
  assert.equal(p.$('directions'), null);
});

test('Step-free: hints on surface and slope, toilets, lifts on the map', async () => {
  p.choose('start', 'Eingang');
  p.check('step-free', true);
  await p.settle();
  p.choose('target', 'Spitzmaulnashorn');
  assert.match(p.text('result'), /Steigungen sind nicht erfasst\./);
  assert.equal(p.saved().stepFree, true);
  assert.match(JSON.stringify(layer('places-on').filter), /"lift"/);
  p.choose('target', 'Nächste Toilette');
  assert.match(p.text('result'), /Min\./);
  assert.doesNotMatch(p.text('result'), /nicht als rollstuhlgerecht/);
  p.check('step-free', false);
  assert.equal(p.saved().stepFree, false);
  assert.doesNotMatch(p.text('result'), /Steigungen/);
});

test('Every target reachable from the entrance gives a line without a gap in the text', async () => {
  const { places } = await import('../../src/data.ts');
  for (const stepFree of [false, true]) {
    p.check('step-free', stepFree);
    for (const o of places.filter((x) => x.points.length && !['main-entrance', 'exit'].includes(x.id)).filter((_, i) => i % 6 === 0)) {
      p.tapMap(o.id);
      p.click('card-route');
      assert.match(p.text('summary'), /^(\d+ Min\.|Du bist schon da|Keine Route gefunden)/, o.id);
      assert.doesNotMatch(p.text('result'), /undefined|\{\d\}/, o.id);
    }
  }
  p.check('step-free', false);
});

test('No open path between two points: says so', () => {
  const { edges } = graph, old = edges.map((k) => k.blocked);
  p.choose('start', 'Eingang');
  for (const k of edges) k.blocked = true;
  p.choose('target', 'Koala');
  for (const [i, k] of edges.entries()) k.blocked = old[i];
  assert.match(p.text('result'), /Keine Route gefunden/);
  assert.match(p.text('summary'), /^Keine Route gefunden Koala/);
});

test('Removing the target leads back to the search line', () => {
  p.click('clear-target');
  assert.equal(p.$('summary').hidden, true);
  assert.equal(document.activeElement, p.$('where-to'));
});

test('Card: tapping the map shows the place, the route begins with the button', () => {
  p.tapMap('koala');
  assert.equal(p.$('card').hidden, false);
  assert.equal(p.text('card-name'), 'Koala');
  assert.match(p.text('card-text'), /Min\. ab Eingang · Gründer-Garten/);
  assert.equal(p.$('card-info').hidden, false);
  p.click('card-tour');
  assert.equal(p.text('card-tour'), '✓ In der Tour');
  assert.equal(pressed('card-tour'), 'true');
  assert.deepEqual(p.saved().wishlist, ['koala']);
  p.click('card-tour');
  assert.equal(pressed('card-tour'), 'false');
  p.click('card-info');
  assert.equal(p.text('list-title'), 'Koala');
  p.click('list-close');
  p.click('card-route');
  assert.equal(p.$('card').hidden, true);
  assert.match(p.text('summary'), /Koala$/);
});

test('Card: closes with the X, with Escape and with a tap beside it', () => {
  for (const close of [() => p.click('card-close'), () => p.fire(document, 'keydown', { key: 'Escape' }), () => p.tapMap()]) {
    p.tapMap('koala');
    assert.equal(p.$('card').hidden, false);
    close();
    assert.equal(p.$('card').hidden, true);
  }
  p.click('card-info'); p.click('card-tour'); p.click('card-start'); p.click('card-route');
  assert.equal(p.$('list').open, false, 'without a card its buttons do nothing');
});

test('Several animals in one enclosure: short selection, then the card', () => {
  p.tapMap('pudu', 'truthahngeier');
  assert.equal(p.$('hits').querySelectorAll('button').length, 2);
  p.click(p.button('hits', 'Truthahngeier'));
  assert.equal(p.text('card-name'), 'Truthahngeier');
  p.click('card-close');
});

test('Facilities have no tour button, the card names the zone', () => {
  p.tapMap('zooshop-am-ausgang');
  assert.equal(p.$('card-tour').hidden, true);
  assert.equal(p.$('card-info').hidden, true);
  assert.match(p.text('card-text'), /Service/);
  p.tapMap('shop-exit');
  assert.equal(p.text('card-name'), 'Ausgang Zooshop');
  assert.doesNotMatch(p.text('card-text'), /Eingang und Ausgang/);
  p.click('card-close');
});

test('Panel opens and closes, the focus moves along', () => {
  p.click('summary-toggle');
  assert.equal(document.body.classList.contains('open'), true);
  assert.equal(p.$('panel-open').getAttribute('aria-expanded'), 'true');
  assert.equal(document.activeElement, p.$('panel-close'));
  p.click('panel-close');
  assert.equal(document.body.classList.contains('open'), false);
  assert.equal(document.activeElement, p.$('summary-toggle'));
  p.click('summary-toggle');
  p.click('map');
  assert.equal(document.body.classList.contains('open'), false);
});

test('Groups of facilities are switched on and off and saved', () => {
  const b = document.querySelector('#groups [data-group="Toiletten (WC)"]');
  b.click();
  assert.equal(b.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(p.saved().snapshot.groups, ['Toiletten (WC)']);
  b.click();
  assert.equal(b.getAttribute('aria-pressed'), 'false');
  assert.equal(p.saved().snapshot.groups, undefined);
});

test('High contrast recolours the map and back', async () => {
  const before = layer('water').paint['fill-color'];
  p.check('contrast', true);
  await p.settle();
  assert.equal(document.documentElement.classList.contains('contrast'), true);
  assert.equal(layer('water').paint['fill-color'], '#9fd0ff');
  p.check('contrast', false);
  await p.settle();
  assert.equal(layer('water').paint['fill-color'], before);
});

test('Moving the map by hand is remembered, the overview button brings everything back', () => {
  p.map.jumpTo({ zoom: 18 });
  p.map.emit('dragstart'); p.map.emit('moveend');
  assert.equal(p.$('overview').hidden, false);
  assert.equal(p.saved().snapshot.view[2], 18);
  p.click('overview'); p.draw();
  assert.equal(p.map.lastFit.padding, 12);
});

test('Compass appears on a turned map and turns it north', () => {
  p.map.jumpTo({ bearing: 40 });
  assert.equal(p.$('compass').hidden, false);
  p.click('compass');
  assert.equal(p.map.getBearing(), 0);
  assert.equal(p.$('compass').hidden, true);
});

test('More: info dialog with the dates of the data, encyclopedia', () => {
  p.click('info-open');
  assert.equal(p.$('info').open, true);
  assert.match(p.text('as-of'), /\d{4}/);
  assert.match(p.text('hours-as-of'), /^\d\d\.\d\d\.\d{4}$/);
  p.$('info').close();
  p.click('encyclopedia-open');
  assert.equal(p.text('list-title'), 'Tierlexikon');
  p.click('list-close');
  p.click('animal-info');
  assert.equal(p.text('list-title'), 'Koala');
  p.click('list-close');
});

test('Bar stays inside the visible part of the screen', () => {
  const main = document.querySelector('main'), meta = document.querySelector('meta[name=viewport]'), normal = meta.content;
  main.getBoundingClientRect = () => ({ bottom: 780 });
  p.view.height = 700;
  p.fire(p.view, 'resize');
  assert.equal(main.style.bottom, '80px');
  assert.equal(p.$('search').style.getPropertyValue('--height'), '700px');
  p.view.height = 780; globalThis.scrollY = 20;
  p.fire(p.window, 'focus');
  assert.equal(globalThis.scrollY, 0);
  assert.equal(main.style.bottom, '0px');
  p.view.scale = 1.5;
  p.fire(p.view, 'scroll');
  assert.match(meta.content, /maximum-scale=1/);
  p.wait(300);
  assert.equal(meta.content, normal);
  p.view.scale = 1;
  p.click('info-open'); p.view.height = 500; p.fire(p.window, 'focus');
  assert.equal(main.style.bottom, '0px', 'not while a dialog is open');
  p.$('info').close(); p.view.height = 780;
});

test('The line above the map follows the clock', () => {
  p.setTime('2026-10-06T10:05:00+02:00'); p.wait(10_000);
  assert.match(p.text('now'), /jetzt: Pinguine/);
  p.setTime('2026-10-06T16:30:00+02:00'); p.wait(10_000);
  assert.match(p.text('now'), /Fütterungen ?Für heute vorbei/);
});

test('Start over: empties the storage of the day and reloads', () => {
  p.click('start-over');
  assert.equal(p.reloads.count, 1);
  assert.equal(p.saved()?.snapshot, undefined);
});

test('Language button saves the choice and reloads', () => {
  assert.equal(p.text('language'), 'English');
  p.click('language');
  assert.equal(p.saved().language, 'en');
  assert.equal(p.reloads.count, 2);
});
