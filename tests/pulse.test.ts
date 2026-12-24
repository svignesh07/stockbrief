import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPulse, headlinesFor, istDay, sharesHeldBefore } from '../src/services/pulse';
import type { PricesFile } from '../src/services/prices';
import type { ActionsFile } from '../src/services/actions';
import type { Company, NewsEvent } from '../src/types';

const NOW = Date.parse('2026-12-22T11:00:00Z');
const MARKET = '2026-12-22T09:50:00Z'; // 15:20 IST, trading day 2026-12-22

const co = (symbol: string, txs: Array<{ date: string; quantity: number; price: number }> = [{ date: '2026-10-01', quantity: 10, price: 100 }], status: 'OWNED' | 'WATCHLIST' = 'OWNED'): Company =>
  ({ id: symbol, name: `${symbol} Ltd`, symbol, exchange: 'NSE', aliases: [], status, transactions: txs.map((t, i) => ({ id: `${symbol}${i}`, ...t })), keywords: [], notes: '', thesis: '', horizon: '', industryKeywords: [] }) as unknown as Company;

const prices = (q: Record<string, [number, number | null]>): PricesFile => ({
  generatedAt: MARKET,
  marketTime: MARKET,
  quotes: Object.fromEntries(Object.entries(q).map(([s, [price, prevClose]]) => [s, { price, prevClose }])),
});

const ev = (symbol: string, headline: string, importance: NewsEvent['importance'] = 'MEDIUM', ageH = 5, relevance: NewsEvent['relevance'] = 'direct'): NewsEvent =>
  ({ id: headline, headline, summary: '', items: [{ url: `https://news.test/${encodeURIComponent(headline)}`, sourceName: 'Mint' }], symbols: [symbol], industrySymbols: [], relevance, importance, sentiment: 'NEUTRAL', category: 'OTHER', reasons: [], publishedAt: new Date(NOW - ageH * 3600e3).toISOString(), firstPublishedAt: new Date(NOW - ageH * 3600e3).toISOString(), hasOfficial: false, hedged: false, demo: false, sourceNames: ['Mint'] }) as unknown as NewsEvent;

test('holdings are ranked by rupee impact, not by percentage', () => {
  // BIG: 1000 shares, +1.0% of 100 = +1000. SMALL: 10 shares, +6% of 100 = +60.
  const p = buildPulse([co('BIG', [{ date: '2026-10-01', quantity: 1000, price: 90 }]), co('SMALL')], prices({ BIG: [101, 100], SMALL: [106, 100] }), null, [], NOW);
  assert.deepEqual(p.rows.map((r) => r.symbol), ['BIG', 'SMALL']);
  assert.equal(p.rows[0]?.impact, 1000);
  assert.equal(p.total, 1060);
});

test('share is measured against the day\'s gains (or losses) only, so it never exceeds 100%', () => {
  const p = buildPulse([co('UP', [{ date: '2026-10-01', quantity: 100, price: 1 }]), co('DN')], prices({ UP: [110, 100], DN: [95, 100] }), null, [], NOW);
  // UP +1000, DN -50, total +950: UP is all of the gains, DN all of the losses
  const up = p.rows.find((r) => r.symbol === 'UP');
  const dn = p.rows.find((r) => r.symbol === 'DN');
  assert.equal(up?.shareOfTotal, 1);
  assert.equal(dn?.shareOfTotal, 1);
  const two = buildPulse([co('A', [{ date: '2026-10-01', quantity: 30, price: 1 }]), co('B', [{ date: '2026-10-01', quantity: 10, price: 1 }])], prices({ A: [101, 100], B: [101, 100] }), null, [], NOW);
  assert.equal(two.rows.find((r) => r.symbol === 'A')?.shareOfTotal, 0.75);
  assert.deepEqual(p.up.map((r) => r.symbol), ['UP']);
  assert.deepEqual(p.down.map((r) => r.symbol), ['DN']);
});

test('purchases made on the trading day are not counted in that day\'s move', () => {
  const c = co('NEW', [
    { date: '2026-12-01', quantity: 10, price: 100 },
    { date: '2026-12-22', quantity: 90, price: 100 },
  ]);
  assert.deepEqual(sharesHeldBefore(c, '2026-12-22'), { counted: 10, total: 100 });
  const p = buildPulse([c], prices({ NEW: [110, 100] }), null, [], NOW);
  assert.equal(p.rows[0]?.quantity, 10);
  assert.equal(p.rows[0]?.impact, 100);
  const onlyToday = buildPulse([co('T', [{ date: '2026-12-22', quantity: 5, price: 100 }])], prices({ T: [110, 100] }), null, [], NOW);
  assert.equal(onlyToday.rows.length, 0);
  assert.equal(onlyToday.skipped[0]?.reason, 'bought-today');
  assert.equal(onlyToday.total, null);
});

test('an undated purchase is counted; the trading day is taken in India time', () => {
  assert.deepEqual(sharesHeldBefore(co('U', [{ date: '', quantity: 7, price: 1 }]), '2026-12-22'), { counted: 7, total: 7 });
  // 22:30 UTC on the 21st is already the 22nd in India
  assert.equal(istDay('2026-12-21T22:30:00Z'), '2026-12-22');
  assert.equal(istDay('2026-12-22T09:50:00Z'), '2026-12-22');
});

test('missing data is reported, never guessed', () => {
  const p = buildPulse([co('NOPRICE'), co('NOPREV'), co('OK')], prices({ NOPREV: [100, null], OK: [101, 100] }), null, [], NOW);
  assert.deepEqual(p.rows.map((r) => r.symbol), ['OK']);
  assert.deepEqual(p.skipped.map((s) => [s.symbol, s.reason]).sort(), [['NOPREV', 'no-prev-close'], ['NOPRICE', 'no-price']]);
  assert.equal(p.holdings, 3);
  const none = buildPulse([co('A')], null, null, [], NOW);
  assert.equal(none.asOf, null);
  assert.equal(none.total, null);
  assert.equal(none.skipped[0]?.reason, 'no-price');
});

test('a recent split or bonus, or an implausible move, is set aside and not counted in the total', () => {
  const actions: ActionsFile = { generatedAt: MARKET, actions: { SPLIT: [{ date: '2026-12-10', numerator: 2, denominator: 1 }] } } as unknown as ActionsFile;
  const p = buildPulse([co('SPLIT'), co('WILD'), co('OK')], prices({ SPLIT: [50, 100], WILD: [10, 100], OK: [101, 100] }), actions, [], NOW);
  assert.deepEqual(p.rows.map((r) => r.symbol), ['OK']);
  assert.equal(p.total, 10);
  const reasons = Object.fromEntries(p.skipped.map((s) => [s.symbol, s.reason]));
  assert.equal(reasons.SPLIT, 'corporate-action');
  assert.equal(reasons.WILD, 'implausible');
  assert.match(p.skipped.find((s) => s.symbol === 'SPLIT')?.detail ?? '', /2:1 split or bonus/);
});

test('watchlist companies have no rupee impact and are ignored', () => {
  const p = buildPulse([co('W', [], 'WATCHLIST'), co('H')], prices({ W: [110, 100], H: [101, 100] }), null, [], NOW);
  assert.deepEqual(p.rows.map((r) => r.symbol), ['H']);
  assert.equal(p.holdings, 1);
});

test('headlines: only direct stories from the last 48 hours, important first, at most two', () => {
  const events = [
    ev('X', 'old', 'HIGH', 60),
    ev('X', 'industry only', 'HIGH', 2, 'industry' as NewsEvent['relevance']),
    ev('X', 'routine', 'LOW', 1),
    ev('X', 'big news', 'CRITICAL', 10),
    ev('X', 'medium', 'MEDIUM', 3),
    ev('Y', 'other company', 'HIGH', 1),
  ];
  const h = headlinesFor(events, 'x', NOW, 2);
  assert.deepEqual(h.list.map((i) => i.headline), ['big news', 'medium']);
  assert.equal(h.count, 3);
  assert.ok(h.list[0]?.url.startsWith('https://news.test/'));
});

test('a big move with no headline is tagged; a small one, or one with news, is not', () => {
  const events = [ev('NEWS', 'results out', 'HIGH', 2)];
  const p = buildPulse([co('NEWS'), co('QUIET'), co('TINY')], prices({ NEWS: [105, 100], QUIET: [95, 100], TINY: [100.5, 100] }), null, events, NOW);
  const by = Object.fromEntries(p.rows.map((r) => [r.symbol, r]));
  assert.equal(by.NEWS?.unexplained, false);
  assert.equal(by.QUIET?.unexplained, true);
  assert.equal(by.TINY?.unexplained, false);
  assert.equal(by.NEWS?.headlines[0]?.headline, 'results out');
});

test('each side lists at most three holdings', () => {
  const cs = ['A', 'B', 'C', 'D', 'E'].map((s) => co(s));
  const p = buildPulse(cs, prices({ A: [101, 100], B: [102, 100], C: [103, 100], D: [104, 100], E: [105, 100] }), null, [], NOW);
  assert.deepEqual(p.up.map((r) => r.symbol), ['E', 'D', 'C']);
  assert.equal(p.rows.length, 5);
});
