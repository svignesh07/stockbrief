import test from 'node:test';
import assert from 'node:assert/strict';
import type { Company } from '../src/types';
import { parsePricesFile, pricesAreStale, valuePortfolio } from '../src/services/prices';
import type { PricesFile } from '../src/services/prices';
import { chunk, parseSpark } from '../scripts/fetch-prices';

const co = (symbol: string, txs: Array<[number, number]>, opts: Partial<Company> = {}): Company => ({
  id: symbol.toLowerCase(), name: symbol, symbol, exchange: 'NSE', status: 'OWNED', aliases: [], industryKeywords: [], thesis: '', horizon: '', notes: '',
  transactions: txs.map(([quantity, price], i) => ({ id: `t${i}`, date: '', quantity, price })), ...opts,
});

const PRICES: PricesFile = {
  generatedAt: '2026-12-21T11:25:20.000Z',
  marketTime: '2026-12-21T10:09:03.000Z',
  quotes: { TCS: { price: 2500, prevClose: 2540 }, ITC: { price: 300, prevClose: null } },
};

test('parseSpark reads price, previous close and strips .NS; skips bad entries', () => {
  const r = parseSpark({
    'TCS.NS': { close: [2500, 2513.7], chartPreviousClose: 2540, timestamp: [1, 1797847742] },
    'M&M.NS': { close: [null, 3484.6], previousClose: 3462, timestamp: [1797847743] },
    'DEAD.NS': { close: [null] },
    'WEIRD.BO': { close: [10] },
    'NEG.NS': { close: [-5] },
    BAD: 3,
  });
  assert.deepEqual(Object.keys(r.quotes).sort(), ['M&M', 'TCS']);
  assert.deepEqual(r.quotes.TCS, { price: 2513.7, prevClose: 2540 });
  assert.deepEqual(r.quotes['M&M'], { price: 3484.6, prevClose: 3462 });
  assert.equal(r.latest, 1797847743);
  assert.deepEqual(parseSpark(null).quotes, {});
});

test('chunk splits into batches', () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(chunk(Array.from({ length: 500 }, (_, i) => i), 20).length, 25);
});

test('parsePricesFile validates and drops junk quotes', () => {
  assert.equal(parsePricesFile(null), null);
  assert.equal(parsePricesFile({ quotes: {} }), null);
  const p = parsePricesFile({ generatedAt: 'x', marketTime: null, quotes: { a: { price: 5, prevClose: 4 }, b: { price: -1 }, c: 'no' } });
  assert.deepEqual(Object.keys(p!.quotes), ['A']);
});

test('valuePortfolio: market value, gain and day change for priced holdings', () => {
  const v = valuePortfolio([co('TCS', [[10, 2000], [10, 2200]])], PRICES); // 20 shares, cost 42,000
  const h = v.holdings.get('TCS')!;
  assert.equal(h.value, 50000);
  assert.equal(h.gain, 8000);
  assert.ok(Math.abs((h.gainPct ?? 0) - 8000 / 42000) < 1e-9);
  assert.equal(v.currentValue, 50000);
  assert.equal(v.invested, 42000);
  assert.equal(v.dayChange, 20 * (2500 - 2540)); // -800
  assert.equal(v.asOf, PRICES.marketTime);
  assert.equal(v.priced, 1);
  assert.equal(v.unpriced, 0);
});

test('unpriced holdings are counted at cost and flagged, never dropped', () => {
  const owned = [co('TCS', [[10, 2000]]), co('NOPRICE', [[5, 100]]), co('BSEONLY', [[1, 50]], { exchange: 'BSE' })];
  const v = valuePortfolio(owned, PRICES);
  assert.equal(v.priced, 1);
  assert.equal(v.unpriced, 2);
  assert.equal(v.holdings.get('NOPRICE')!.price, null);
  assert.equal(v.currentValue, 25000 + 500 + 50);
  assert.equal(v.invested, 20000 + 500 + 50);
  assert.equal(v.gain, 5000); // only the priced holding contributes
  assert.ok(Math.abs((v.gainPct ?? 0) - 0.25) < 1e-9); // 5000 / 20000, unpriced cost excluded
});

test('no prices file: everything at cost, no gain, no day change', () => {
  const v = valuePortfolio([co('TCS', [[10, 2000]])], null);
  assert.equal(v.currentValue, 20000);
  assert.equal(v.gain, 0);
  assert.equal(v.gainPct, null);
  assert.equal(v.dayChange, null);
  assert.equal(v.asOf, null);
});

test('watchlist companies and empty positions are ignored', () => {
  const v = valuePortfolio([co('TCS', [[10, 2000]], { status: 'WATCHLIST' }), co('ITC', [])], PRICES);
  assert.equal(v.holdings.size, 0);
  assert.equal(v.currentValue, 0);
});

test('day change needs a previous close', () => {
  const v = valuePortfolio([co('ITC', [[10, 250]])], PRICES);
  assert.equal(v.holdings.get('ITC')!.dayChange, null);
  assert.equal(v.dayChange, null);
  assert.equal(v.gain, 500);
});

test('prices from before the last close are stale; post-close prices are not', () => {
  const ist = (iso: string) => Date.parse(`${iso}+05:30`);
  const friday = { generatedAt: new Date(ist('2026-12-18T16:30:00')).toISOString(), marketTime: new Date(ist('2026-12-18T15:30:00')).toISOString(), quotes: {} };
  assert.equal(pricesAreStale(friday, ist('2026-12-20T11:00:00')), false); // Sunday: Friday close is the latest
  assert.equal(pricesAreStale(friday, ist('2026-12-22T17:00:00')), true); // Tuesday evening: missing Mon/Tue sessions
  assert.equal(pricesAreStale(null, Date.now()), false);
});
