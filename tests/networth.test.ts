import test from 'node:test';
import assert from 'node:assert/strict';
import type { Company } from '../src/types';
import {
  allocation,
  buildTimeline,
  clipTimeline,
  formatInrCompact,
  investingStreak,
  milestoneProgress,
  monthlyContributions,
  purchasesOf,
} from '../src/services/networth';

const NOW = Date.parse('2026-06-15T12:00:00Z');
const co = (symbol: string, name: string, txs: Array<[string, number, number]>, status: 'OWNED' | 'WATCHLIST' = 'OWNED'): Company => ({
  id: symbol.toLowerCase(), name, symbol, exchange: 'NSE', status, aliases: [], industryKeywords: [], thesis: '', horizon: '', notes: '',
  transactions: txs.map(([date, quantity, price], i) => ({ id: `t${i}`, date, quantity, price })),
});

const A = co('TCS', 'TCS', [['2026-01-10', 10, 100], ['2026-03-05', 5, 200]]); // 1000 + 1000
const B = co('MAHABANK', 'Bank of Maharashtra', [['', 100, 10]]); // undated 1000
const W = co('INFY', 'Infosys', [['2026-02-01', 1, 1]], 'WATCHLIST'); // ignored

test('only owned companies produce purchases', () => {
  assert.equal(purchasesOf([A, B, W]).length, 3);
});

test('timeline is cumulative, ends today and equals the total invested', () => {
  const tl = buildTimeline(purchasesOf([A, B, W]), NOW);
  assert.deepEqual(tl.points.map((p) => p.invested), [2000, 3000, 3000]); // Jan (incl. undated), Mar, today
  assert.equal(tl.undated, 1);
  assert.equal(tl.points[tl.points.length - 1]?.t, NOW);
});

test('timeline is empty without purchases', () => {
  assert.equal(buildTimeline([], NOW).points.length, 0);
});

test('only undated purchases still produce a (flat) timeline ending today', () => {
  const tl = buildTimeline(purchasesOf([B]), NOW);
  assert.equal(tl.points.at(-1)?.invested, 1000);
});

test('clipping carries the amount already invested at the window start', () => {
  const tl = buildTimeline(purchasesOf([A]), NOW);
  const clipped = clipTimeline(tl.points, '6M', NOW);
  assert.equal(clipped.length, tl.points.length); // the first purchase is inside the window, so nothing is clipped
  const long = buildTimeline(purchasesOf([co('X', 'X', [['2020-01-01', 1, 500], ['2026-05-01', 1, 100]])]), NOW);
  const c2 = clipTimeline(long.points, '6M', NOW);
  assert.equal(c2[0]?.invested, 500);
  assert.equal(c2.at(-1)?.invested, 600);
});

test('monthly contributions cover the last 12 months and skip undated', () => {
  const m = monthlyContributions(purchasesOf([A, B]), NOW, 12);
  assert.equal(m.length, 12);
  assert.equal(m.at(-1)?.key, '2026-06');
  assert.equal(m.find((x) => x.key === '2026-01')?.amount, 1000);
  assert.equal(m.find((x) => x.key === '2026-03')?.amount, 1000);
  assert.equal(m.reduce((s, x) => s + x.amount, 0), 2000);
});

test('streak counts consecutive months and tolerates an unfinished current month', () => {
  const p = (d: string) => purchasesOf([co('Z', 'Z', [[d, 1, 1]])])[0]!;
  assert.equal(investingStreak([p('2026-06-01'), p('2026-05-02'), p('2026-04-02')], NOW), 3);
  assert.equal(investingStreak([p('2026-05-02'), p('2026-04-02')], NOW), 2); // June not invested yet
  assert.equal(investingStreak([p('2026-04-02')], NOW), 0); // May missed
  assert.equal(investingStreak([], NOW), 0);
});

test('milestones: progress between rungs and the top of the ladder', () => {
  const m = milestoneProgress(30_000);
  assert.deepEqual(m.reached, [10_000, 25_000]);
  assert.equal(m.next, 50_000);
  assert.equal(m.remaining, 20_000);
  assert.ok(Math.abs(m.fraction - 0.2) < 1e-9);
  assert.equal(milestoneProgress(0).next, 10_000);
  assert.equal(milestoneProgress(2e9).next, null);
});

test('allocation shares add up to 100% and sort by amount', () => {
  const a = allocation([A, B, W], 'company');
  assert.deepEqual(a.map((s) => s.key), ['TCS', 'MAHABANK']); // 2000 vs 1000
  assert.ok(Math.abs(a.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.ok(allocation([A, B], 'sector').length >= 1);
});

test('compact rupee formatting uses Indian units', () => {
  assert.equal(formatInrCompact(0), '₹0');
  assert.equal(formatInrCompact(12_500), '₹12.5K');
  assert.equal(formatInrCompact(150_000), '₹1.5L');
  assert.equal(formatInrCompact(25_000_000), '₹2.5Cr');
});

test('niceScale gives round ticks that cover the maximum', async () => {
  const { niceScale } = await import('../src/services/networth');
  assert.deepEqual(niceScale(336_950).ticks, [0, 100_000, 200_000, 300_000, 400_000]);
  assert.deepEqual(niceScale(67_250).ticks, [0, 20_000, 40_000, 60_000, 80_000]);
  assert.equal(niceScale(0).max, 1);
  for (const v of [1, 7, 999, 12_345, 4_800_000, 3.2e8]) {
    const s = niceScale(v);
    assert.ok(s.max >= v && s.ticks.length >= 2 && s.ticks.length <= 8, String(v));
  }
});
