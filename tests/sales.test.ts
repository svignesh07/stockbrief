import test from 'node:test';
import assert from 'node:assert/strict';
import { calcPosition, checkSale, costEvents, portfolioTotals, validateTransaction } from '../src/services/portfolio';
import { allocation, buildTimeline, costChangesOf, monthlyContributions, purchasesOf } from '../src/services/networth';
import { buildPulse } from '../src/services/pulse';
import { companyFromListing, createInitialState, reducer, sanitizeState } from '../src/services/store';
import type { Company, Transaction } from '../src/types';

const buy = (date: string, quantity: number, price: number): Transaction => ({ id: `b${date}${quantity}`, date, quantity, price });
const sell = (date: string, quantity: number, price: number): Transaction => ({ id: `s${date}${quantity}`, date, quantity, price, side: 'SELL' });
const co = (symbol: string, transactions: Transaction[], status: 'OWNED' | 'WATCHLIST' = 'OWNED'): Company =>
  ({ id: symbol.toLowerCase(), name: `${symbol} Ltd`, symbol, exchange: 'NSE', aliases: [], status, transactions, notes: '', thesis: '', horizon: '', industryKeywords: [] }) as unknown as Company;

test('a sale uses the oldest shares first and locks in the difference', () => {
  // 10 @ 100, then 10 @ 200. Sell 15 @ 300: cost = 10*100 + 5*200 = 2000, proceeds 4500, realized 2500.
  const p = calcPosition([buy('2026-01-01', 10, 100), buy('2026-02-01', 10, 200), sell('2026-03-01', 15, 300)]);
  assert.equal(p.quantity, 5);
  assert.equal(p.invested, 1000, 'what is left is 5 of the 200-rupee shares');
  assert.equal(p.averagePrice, 200);
  assert.equal(p.realized, 2500);
  assert.equal(p.proceeds, 4500);
  assert.equal(p.soldQuantity, 15);
  assert.equal(p.oversold, 0);
});

test('a loss is negative, and selling everything leaves nothing held', () => {
  const p = calcPosition([buy('2026-01-01', 10, 100), sell('2026-02-01', 10, 80)]);
  assert.equal(p.quantity, 0);
  assert.equal(p.invested, 0);
  assert.equal(p.averagePrice, 0);
  assert.equal(p.realized, -200);
});

test('the order of entry does not matter, dates do; same-day purchases come before sales', () => {
  const a = calcPosition([sell('2026-03-01', 5, 150), buy('2026-01-01', 10, 100)]);
  assert.equal(a.quantity, 5);
  assert.equal(a.realized, 250);
  const sameDay = calcPosition([sell('2026-03-01', 5, 150), buy('2026-03-01', 5, 100)]);
  assert.equal(sameDay.oversold, 0, 'bought and sold on the same day is allowed');
  assert.equal(sameDay.quantity, 0);
});

test('undated purchases are the oldest, undated sales the newest', () => {
  const p = calcPosition([buy('', 10, 100), buy('2026-01-01', 10, 200), sell('', 10, 300)]);
  assert.equal(p.realized, 2000, 'the undated 100-rupee shares go first');
  assert.equal(p.invested, 2000);
});

test('a sale larger than the records is flagged and earns no made-up gain', () => {
  const p = calcPosition([buy('2026-01-01', 10, 100), sell('2026-02-01', 15, 150)]);
  assert.equal(p.oversold, 5);
  assert.equal(p.quantity, 0);
  assert.equal(p.soldQuantity, 10);
  assert.equal(p.proceeds, 1500);
  assert.equal(p.realized, 500);
});

test('fractions of a share and paise stay exact', () => {
  const p = calcPosition([buy('2026-01-01', 3, 33.33), sell('2026-02-01', 1, 40)]);
  assert.equal(p.quantity, 2);
  assert.equal(p.invested, 66.66);
  assert.equal(p.realized, 6.67);
});

test('no sales: identical to the plain weighted average', () => {
  const p = calcPosition([{ quantity: 10, price: 100 }, { quantity: 30, price: 200 }]);
  assert.equal(p.quantity, 40);
  assert.equal(p.invested, 7000);
  assert.equal(p.averagePrice, 175);
  assert.equal(p.realized, 0);
});

test('validateTransaction: a sale is marked, wording changes, a purchase carries no side', () => {
  const s = validateTransaction({ date: '2026-02-01', quantity: '5', price: '120', side: 'SELL' });
  assert.deepEqual(s, { ok: true, value: { date: '2026-02-01', quantity: 5, price: 120, side: 'SELL' } });
  const b = validateTransaction({ date: '', quantity: 5, price: 120 });
  assert.deepEqual(b, { ok: true, value: { date: '', quantity: 5, price: 120 } });
  const bad = validateTransaction({ date: '', quantity: 0, price: 10, side: 'SELL' });
  assert.equal(bad.ok, false);
  assert.match((bad as { error: string }).error, /sold/i);
});

test('checkSale rejects selling more than you held on that date, and allows editing within limits', () => {
  const txs = [buy('2026-01-01', 10, 100), buy('2026-03-01', 10, 100), sell('2026-04-01', 5, 150)];
  assert.equal(checkSale(txs, { date: '2026-05-01', quantity: 15, price: 150 }), null, '20 bought, 5 sold, 15 left');
  assert.match(checkSale(txs, { date: '2026-05-01', quantity: 16, price: 150 }) ?? '', /at most 15 shares/);
  assert.match(checkSale(txs, { date: '2026-02-01', quantity: 11, price: 150 }) ?? '', /at most 10 shares on that date/);
  const existingSale = txs[2] as Transaction;
  assert.equal(checkSale(txs, { date: '2026-04-01', quantity: 20, price: 150 }, existingSale.id), null, 'editing the 5-share sale up to all 20');
  assert.match(checkSale([], { date: '', quantity: 1, price: 1 }) ?? '', /no recorded shares/);
});

test('portfolio totals count only shares still held, and report realized gain and closed positions', () => {
  const t = portfolioTotals([
    co('HELD', [buy('2026-01-01', 10, 100), sell('2026-02-01', 4, 150)]),
    co('GONE', [buy('2026-01-01', 10, 50), sell('2026-02-01', 10, 40)]),
    co('WATCH', [], 'WATCHLIST'),
  ]);
  assert.equal(t.holdings, 1);
  assert.equal(t.closed, 1);
  assert.equal(t.totalInvested, 600);
  assert.equal(t.totalShares, 6);
  assert.equal(t.realized, 200 - 100);
  assert.equal(t.proceeds, 600 + 400);
});

test('cost changes: a sale removes the cost of the shares sold, so the line ends at what you still hold', () => {
  const c = co('X', [buy('2026-01-01', 10, 100), buy('2026-02-01', 10, 200), sell('2026-03-01', 15, 300)]);
  assert.deepEqual(costEvents(c.transactions), [
    { date: '2026-01-01', paise: 100000 },
    { date: '2026-02-01', paise: 200000 },
    { date: '2026-03-01', paise: -200000 },
  ]);
  const now = Date.parse('2026-06-01');
  const line = buildTimeline(costChangesOf([c]), now);
  assert.deepEqual(line.points.map((p) => p.invested), [1000, 3000, 1000, 1000]);
  assert.equal(calcPosition(c.transactions).invested, 1000);
});

test('monthly contributions and the purchase count use purchases only', () => {
  const c = co('X', [buy('2026-05-10', 10, 100), sell('2026-05-20', 5, 150)]);
  const buys = purchasesOf([c]);
  assert.equal(buys.length, 1);
  const m = monthlyContributions(buys, Date.parse('2026-05-25'), 2);
  assert.equal(m[1]?.amount, 1000);
  assert.equal(m[1]?.count, 1);
});

test('allocation by cost weighs what you still hold', () => {
  const slices = allocation([co('A', [buy('2026-01-01', 10, 100), sell('2026-02-01', 5, 120)]), co('B', [buy('2026-01-01', 1, 500)])], 'company');
  assert.deepEqual(slices.map((s) => [s.key, s.amount]), [['A', 500], ['B', 500]].sort((a, b) => String(a[0]).localeCompare(String(b[0]))));
});

test('the pulse counts shares held through the day: a share sold before it took no part', () => {
  const NOW = Date.parse('2026-12-22T11:00:00Z');
  const MARKET = '2026-12-22T09:50:00Z';
  const prices = { generatedAt: MARKET, marketTime: MARKET, quotes: { X: { price: 110, prevClose: 100 } } };
  const held = co('X', [buy('2026-01-01', 10, 50), sell('2026-12-01', 4, 90)]);
  const p = buildPulse([held], prices, null, [], NOW);
  assert.equal(p.rows[0]?.quantity, 6);
  assert.equal(p.rows[0]?.impact, 60);
  const soldOnTheDay = co('X', [buy('2026-01-01', 10, 50), sell('2026-12-22', 4, 105)]);
  assert.equal(buildPulse([soldOnTheDay], prices, null, [], NOW).rows[0]?.quantity, 10, 'a same-day sale did not skip the day');
  const allSold = co('X', [buy('2026-01-01', 10, 50), sell('2026-12-01', 10, 90)]);
  const none = buildPulse([allSold], prices, null, [], NOW);
  assert.equal(none.holdings, 0);
  assert.equal(none.rows.length, 0);
});

test('a sale survives the reducer, a backup round trip and sanitising; junk sides become purchases', () => {
  let state = createInitialState();
  state = reducer(state, { type: 'company/add', company: { ...companyFromListing('TCS', 'Tata Consultancy Services Ltd.', 'OWNED'), id: 'tcs' } });
  const id = 'tcs';
  state = reducer(state, { type: 'tx/add', companyId: id, tx: { date: '2026-01-01', quantity: 10, price: 100 } });
  state = reducer(state, { type: 'tx/add', companyId: id, tx: { date: '2026-02-01', quantity: 4, price: 120, side: 'SELL' } });
  const saved = JSON.parse(JSON.stringify(state));
  const back = sanitizeState(saved);
  const txs = back?.companies.find((c) => c.id === id)?.transactions ?? [];
  assert.deepEqual(txs.map((t) => t.side), [undefined, 'SELL']);
  saved.companies.find((c: Company) => c.id === id).transactions[1].side = 'WEIRD';
  assert.equal(sanitizeState(saved)?.companies.find((c) => c.id === id)?.transactions[1]?.side, undefined);
});
