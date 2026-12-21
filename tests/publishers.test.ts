import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PUBLISHER_IDS, filterByPublisher, keepItem, publisherIdOf } from '../src/news/publishers';
import { sanitizeState } from '../src/services/store';

const item = (sourceName: string, sourceType: 'journalism' | 'official' = 'journalism', demo = false) => ({ sourceName, sourceType, demo });
const on = { publisherFilter: true, publishers: DEFAULT_PUBLISHER_IDS };

test('recognises the chosen publishers by their usual names', () => {
  assert.equal(publisherIdOf('The Hindu'), 'the-hindu');
  assert.equal(publisherIdOf('The Hindu BusinessLine'), 'the-hindu');
  assert.equal(publisherIdOf('BusinessLine'), 'the-hindu');
  assert.equal(publisherIdOf('The Economic Times'), 'economic-times');
  assert.equal(publisherIdOf('Economic Times'), 'economic-times');
  assert.equal(publisherIdOf('Livemint'), 'mint');
  assert.equal(publisherIdOf('Mint'), 'mint');
  assert.equal(publisherIdOf('Rediff.com'), 'rediff');
  assert.equal(publisherIdOf('NDTV Profit'), 'ndtv-profit');
  assert.equal(publisherIdOf('India Today'), 'india-today');
});

test('does not confuse similar names', () => {
  assert.equal(publisherIdOf('NDTV'), null, 'general NDTV is not NDTV Profit');
  assert.equal(publisherIdOf('The Hindustan Times'), null);
  assert.equal(publisherIdOf('Business Today'), null);
  assert.equal(publisherIdOf('Minting Press'), null);
  assert.equal(publisherIdOf('LinkedIn'), null);
});

test('filter keeps chosen publishers, official sources and demo items, hides the rest', () => {
  const items = [item('The Economic Times'), item('Livemint'), item('LinkedIn'), item('The Indian Express'), item('RBI press releases', 'official'), item('Whatever', 'journalism', true)];
  const { kept, hidden } = filterByPublisher(items, on);
  assert.deepEqual(kept.map((i) => i.sourceName), ['The Economic Times', 'Livemint', 'RBI press releases', 'Whatever']);
  assert.equal(hidden, 2);
});

test('an unchecked publisher is hidden; turning the filter off shows everything', () => {
  assert.equal(keepItem(item('Livemint'), { publisherFilter: true, publishers: ['rediff'] }), false);
  const all = filterByPublisher([item('LinkedIn'), item('Livemint')], { publisherFilter: false, publishers: [] });
  assert.equal(all.kept.length, 2);
  assert.equal(all.hidden, 0);
});

test('saved preferences without the new fields default to the five publishers, and junk ids are dropped', () => {
  const base = { version: 1, companies: [], saved: {}, read: {} };
  const old = sanitizeState({ ...base, prefs: { theme: 'dark' } });
  assert.equal(old?.prefs.publisherFilter, true);
  assert.deepEqual(old?.prefs.publishers, DEFAULT_PUBLISHER_IDS);
  const odd = sanitizeState({ ...base, prefs: { publishers: ['mint', 'nope', 5], publisherFilter: false } });
  assert.deepEqual(odd?.prefs.publishers, ['mint']);
  assert.equal(odd?.prefs.publisherFilter, false);
});
