import test from 'node:test';
import assert from 'node:assert/strict';
import { nextVisit, parseVisit, SESSION_GAP_MS, touchVisit } from '../src/services/visit';
import { changeFor, topMovers } from '../src/services/movers';
import type { PricesFile } from '../src/services/prices';
import type { ActionsFile } from '../src/services/actions';

test('the first visit has no "since"; a return within 30 minutes keeps the old window', () => {
  const t0 = 1_000_000_000_000;
  const first = nextVisit(null, t0);
  assert.equal(first.since, null);
  const reload = nextVisit(touchVisit(first, t0 + 60_000), t0 + 5 * 60_000);
  assert.equal(reload.since, null, 'still the same visit');
});

test('a return after the idle gap starts a new visit that compares against the last activity', () => {
  const t0 = 1_000_000_000_000;
  const stored = { since: null, lastActive: t0 };
  const later = nextVisit(stored, t0 + SESSION_GAP_MS + 1);
  assert.equal(later.since, t0);
  assert.equal(later.lastActive, t0 + SESSION_GAP_MS + 1);
  const sameAgain = nextVisit({ since: t0, lastActive: t0 + 10 * 60_000 }, t0 + 20 * 60_000);
  assert.equal(sameAgain.since, t0, 'within the gap the comparison point does not move');
});

test('parseVisit rejects junk', () => {
  assert.equal(parseVisit('x'), null);
  assert.equal(parseVisit({ lastActive: 'a' }), null);
  assert.deepEqual(parseVisit({ since: 5, lastActive: 9 }), { since: 5, lastActive: 9 });
  assert.deepEqual(parseVisit({ since: 'no', lastActive: 9 }), { since: null, lastActive: 9 });
});

const NOW = Date.parse('2026-12-21T10:00:00Z');
const prices: PricesFile = {
  generatedAt: '2026-12-21T09:00:00Z',
  marketTime: null,
  quotes: { UP: { price: 110, prevClose: 100 }, UP2: { price: 103, prevClose: 100 }, DOWN: { price: 90, prevClose: 100 }, SPLIT: { price: 50, prevClose: 100 }, WILD: { price: 300, prevClose: 100 }, NOPREV: { price: 10, prevClose: null } },
};
const actions: ActionsFile = { generatedAt: '2026-12-21T00:00:00Z', actions: { SPLIT: [{ date: '2026-12-15', numerator: 2, denominator: 1 }] } };

test('changeFor needs a previous close', () => {
  assert.equal(changeFor(prices, 'up')!.changePct.toFixed(1), '10.0');
  assert.equal(changeFor(prices, 'NOPREV'), null);
  assert.equal(changeFor(prices, 'MISSING'), null);
  assert.equal(changeFor(null, 'UP'), null);
});

test('topMovers ranks, and leaves out split-affected and implausible moves', () => {
  const m = topMovers(prices, actions, ['UP', 'UP2', 'DOWN', 'SPLIT', 'WILD', 'NOPREV'], NOW, 5);
  assert.deepEqual(m.gainers.map((x) => x.symbol), ['UP', 'UP2']);
  assert.deepEqual(m.losers.map((x) => x.symbol), ['DOWN']);
  assert.equal(topMovers(prices, actions, ['UP', 'UP2'], NOW, 1).gainers.length, 1);
});

test('priceInfo: price and day change, left out after a split or bonus, null without a quote', async () => {
  const { priceInfo } = await import('../src/services/movers');
  const prices: PricesFile = { generatedAt: '2026-12-22T09:50:00Z', marketTime: '2026-12-22T09:50:00Z', quotes: { UP: { price: 110, prevClose: 100 }, NOPREV: { price: 50, prevClose: null }, SPLIT: { price: 50, prevClose: 100 }, WILD: { price: 10, prevClose: 100 } } };
  const actions = { generatedAt: '2026-12-22T00:00:00Z', actions: { SPLIT: [{ date: '2026-12-10', numerator: 2, denominator: 1 }] } } as unknown as ActionsFile;
  const now = Date.parse('2026-12-22T11:00:00Z');
  assert.deepEqual(priceInfo(prices, actions, 'up', now), { price: 110, changePct: 10.000000000000009, mechanical: false });
  assert.deepEqual(priceInfo(prices, actions, 'NOPREV', now), { price: 50, changePct: null, mechanical: false });
  assert.deepEqual(priceInfo(prices, actions, 'SPLIT', now), { price: 50, changePct: null, mechanical: true });
  assert.equal(priceInfo(prices, actions, 'WILD', now)?.changePct, null, 'a 90% one-day move is not shown as a change');
  assert.equal(priceInfo(prices, actions, 'NONE', now), null);
  assert.equal(priceInfo(null, actions, 'UP', now), null);
});
