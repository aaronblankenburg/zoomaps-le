import test from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../support/app.mjs';

const one = (id, name, more) => ({ id, name, name_en: name, scientific: `${name} latinus`, group: 'Fisch', zone: 'Gründer-Garten', sources: ['https://de.wikipedia.org/wiki/X', 'https://www.wikidata.org/wiki/Q1', 'https://example.org/book'], ...more });
globalThis.$species = [
  one('koala', 'Koala', { target: 'koala', group: 'Säugetier', status: 'VU', zoo: 'koala', text: ['Schläft viel.', 'Sleeps a lot.'], facts: { size: ['80 cm', '80 cm'], diet: ['Eukalyptus', 'Eucalyptus'] } }),
  one('seepferdchen', 'Seepferdchen', { target: 'fische-aquarium' }),
  one('clownfisch', 'Clownfisch', { target: 'fische-aquarium', text: ['Lebt in Anemonen.', 'Lives in anemones.'] }),
  one('seestern', 'Seestern', { target: 'fische-aquarium', group: 'Wirbelloses' }),
  one('pudu', 'Südpudu', { target: 'pudu', zone: 'Südamerika', group: 'Säugetier' }),
  one('truthahngeier', 'Truthahngeier', { target: 'truthahngeier', zone: 'Südamerika', group: 'Vogel' }),
  one('nasenbaer', 'Nasenbär', { target: 'pudu', zone: 'Südamerika', group: 'Säugetier' }),
  one('kranich', 'Kranich', { zone: 'Asien', group: 'Vogel', district: 'Himalaya' }),
  one('ente', 'Ente', { zone: 'Asien', group: 'Vogel' }),
];
const p = await openPage().start();
const content = () => p.text('list-content');
const follow = (name) => p.click(p.button('list-content', name));

test('Profile: fact, table, red list, sources, link to the zoo', () => {
  p.tapMap('koala');
  p.click('card-info');
  assert.match(content(), /Koala latinus.*Säugetier · Gründer-Garten.*Wusstest du\? Schläft viel\..*Größe80 cmNahrungEukalyptusRote Listegefährdet/);
  const links = [...p.$('list-content').querySelectorAll('a')].map((a) => [a.textContent, a.getAttribute('href')]);
  assert.deepEqual(links.map(([x]) => x), ['Seite des Zoos', 'Wikipedia (de)', 'Wikidata', 'example.org']);
  assert.equal(links[0][1], 'https://www.zoo-leipzig.de/tier/koala/');
  follow('Zur Tour');
  assert.ok(p.button('list-content', '✓ In der Tour'));
  assert.deepEqual(p.saved().wishlist, ['koala']);
  follow('Hinführen');
  assert.equal(p.$('list').open, false);
  assert.match(p.text('target'), /Koala/);
});

test('House: species by group, there and back again', () => {
  p.tapMap('fische-aquarium');
  p.click('card-info');
  assert.equal(p.text('list-title'), 'Aquarium');
  assert.match(content(), /3 Arten.*Fische.*Clownfisch.*Seepferdchen.*Wirbellose.*Seestern/);
  follow('Clownfisch');
  assert.match(content(), /Fisch · Aquarium/);
  follow('Alle Arten: Aquarium');
  assert.equal(p.text('list-title'), 'Aquarium');
  follow('‹'); follow('‹');
  assert.equal(p.text('list-title'), 'Aquarium');
  p.click('list-close');
});

test('Neighbours in the same enclosure', () => {
  p.tapMap('pudu');
  p.click('card-info');
  assert.match(content(), /Wohnt auch hier.*Nasenbär.*Truthahngeier/);
  follow('Nasenbär');
  assert.match(content(), /bei: Pudu/);
  p.click('list-close');
});

test('Minor species in the search lead to their house or open the profile', () => {
  p.choose('target', 'Seepferdchen');
  assert.match(p.text('target'), /Aquarium/);
  p.click('target');
  p.type('search-input', 'Kranich');
  const hit = [...p.$('hits').querySelectorAll('button')].find((b) => /Himalaya, genauer Ort unbekannt/.test(b.textContent));
  p.click(hit);
  assert.equal(p.text('list-title'), 'Kranich');
  assert.equal(p.button('list-content', 'Hinführen'), undefined);
  p.click('list-close');
});

test('Encyclopedia: by zone, search, keeps the place when coming back', () => {
  p.click('encyclopedia-open');
  assert.match(content(), /Gründer-Garten \(4\).*Asien \(2\).*Südamerika \(3\)/);
  assert.match(content(), /Die Liste folgt dem Tierlexikon des Zoos/);
  const zone = p.$('list-content').querySelector('details');
  zone.open = true; zone.ontoggle();
  follow('Koala'); follow('‹');
  assert.equal(p.$('list-content').querySelector('details').open, true);
  const again = p.$('list-content').querySelector('details');
  again.open = false; again.ontoggle();
  const field = p.$('list-content').querySelector('input');
  p.type(field, 'see');
  assert.equal(p.$('list-content').querySelectorAll('button.row').length, 2);
  p.type(field, 'xyz');
  assert.match(content(), /Nichts mit diesem Namen gefunden/);
  p.click('list-close');
});
