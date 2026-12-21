import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PUBLISHER_IDS, keepItem, publisherIdOf } from '../src/news/publishers';
import { sanitizeState } from '../src/services/store';

const item = (sourceName: string, sourceType: 'journalism' | 'official' = 'journalism', demo = false) => ({ sourceName, sourceType, demo });
const on = { publishers: DEFAULT_PUBLISHER_IDS };

test('recognises the chosen publishers by their usual names', () => {
  assert.equal(publisherIdOf('The Hindu'), 'the-hindu');
  assert.equal(publisherIdOf('The Hindu BusinessLine'), 'the-hindu');
  assert.equal(publisherIdOf('BusinessLine'), 'the-hindu');
  assert.equal(publisherIdOf('The Economic Times'), 'economic-times');
  assert.equal(publisherIdOf('Economic Times'), 'economic-times');
  assert.equal(publisherIdOf('Livemint'), 'mint');
  assert.equal(publisherIdOf('Mint'), 'mint');
  assert.equal(publisherIdOf('Rediff.com'), 'rediff');
  assert.equal(publisherIdOf('money.rediff'), 'rediff', 'the label Bing uses for Rediff Money');
  assert.equal(publisherIdOf('NDTV Profit'), 'ndtv-profit');
  assert.equal(publisherIdOf('India Today'), 'india-today');
  assert.equal(publisherIdOf('CNBC TV18'), 'cnbc-tv18');
  assert.equal(publisherIdOf('CNBCTV18'), 'cnbc-tv18');
  assert.equal(publisherIdOf('Business Today'), 'business-today');
});

test('does not confuse similar names', () => {
  assert.equal(publisherIdOf('NDTV'), null, 'general NDTV is not NDTV Profit');
  assert.equal(publisherIdOf('The Hindustan Times'), null);
  assert.equal(publisherIdOf('Minting Press'), null);
  assert.equal(publisherIdOf('LinkedIn'), null);
});

test('keeps chosen publishers, official sources and demo items, drops the rest', () => {
  const items = [item('The Economic Times'), item('Livemint'), item('LinkedIn'), item('The Indian Express'), item('RBI press releases', 'official'), item('Whatever', 'journalism', true)];
  assert.deepEqual(items.filter((i) => keepItem(i, on)).map((i) => i.sourceName), ['The Economic Times', 'Livemint', 'RBI press releases', 'Whatever']);
});

test('an unticked publisher is hidden', () => {
  assert.equal(keepItem(item('Livemint'), { publishers: ['rediff'] }), false);
  assert.equal(keepItem(item('Rediff.com'), { publishers: ['rediff'] }), true);
});

test('saved preferences without the new fields default to the five publishers, and junk ids are dropped', () => {
  const base = { version: 1, companies: [], saved: {}, read: {} };
  const old = sanitizeState({ ...base, prefs: { theme: 'dark' } });
    assert.deepEqual(old?.prefs.publishers, DEFAULT_PUBLISHER_IDS);
  const odd = sanitizeState({ ...base, prefs: { publishers: ['mint', 'nope', 5] } });
  assert.deepEqual(odd?.prefs.publishers, ['mint']);
});

test('older, longer time windows in saved preferences fall back to 48 hours', () => {
  const base = { version: 1, companies: [], saved: {}, read: {} };
  for (const w of ['7d', '30d', 'all']) assert.equal(sanitizeState({ ...base, prefs: { briefingWindow: w } })?.prefs.briefingWindow, '48h');
  assert.equal(sanitizeState({ ...base, prefs: { briefingWindow: '24h' } })?.prefs.briefingWindow, '24h');
});
