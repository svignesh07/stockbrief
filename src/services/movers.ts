import type { PricesFile } from './prices';
import type { ActionsFile } from './actions';
import { recentActions } from './actions';

export interface Mover {
  symbol: string;
  price: number;
  /** Change since the previous close, as a percentage. */
  changePct: number;
}

/** Day change for one symbol from the prices snapshot; null without a previous close. */
export function changeFor(prices: PricesFile | null, symbol: string): Mover | null {
  const q = prices?.quotes[symbol.toUpperCase()];
  if (!q || q.prevClose === null || q.prevClose <= 0) return null;
  return { symbol: symbol.toUpperCase(), price: q.price, changePct: (q.price / q.prevClose - 1) * 100 };
}

/**
 * Biggest gainers and losers among `symbols`. A company with a split or bonus in the last 90 days is left out
 * (its price change can be mechanical), and so is any move beyond +-40%, which on one day is almost always a
 * data problem or a corporate action Yahoo did not flag.
 */
export function topMovers(
  prices: PricesFile | null,
  actions: ActionsFile | null,
  symbols: readonly string[],
  now: number,
  count = 5
): { gainers: Mover[]; losers: Mover[] } {
  const all: Mover[] = [];
  for (const s of symbols) {
    if (recentActions(actions, s, now).length) continue;
    const m = changeFor(prices, s);
    if (m && Math.abs(m.changePct) <= 40) all.push(m);
  }
  const gainers = all.filter((m) => m.changePct > 0).sort((a, b) => b.changePct - a.changePct).slice(0, count);
  const losers = all.filter((m) => m.changePct < 0).sort((a, b) => a.changePct - b.changePct).slice(0, count);
  return { gainers, losers };
}

export interface PriceInfo {
  price: number;
  /** Change since the previous close, as a percentage; null when it is unknown or not meaningful. */
  changePct: number | null;
  /** True when a recent split or bonus makes the day's change unreliable, so it is not given. */
  mechanical: boolean;
}

/** Delayed price and day change for one company, or null when the price file has no quote for it. */
export function priceInfo(prices: PricesFile | null, actions: ActionsFile | null, symbol: string, now: number): PriceInfo | null {
  const q = prices?.quotes[symbol.toUpperCase()];
  if (!q) return null;
  if (recentActions(actions, symbol, now).length) return { price: q.price, changePct: null, mechanical: true };
  const m = changeFor(prices, symbol);
  return { price: q.price, changePct: m && Math.abs(m.changePct) <= 40 ? m.changePct : null, mechanical: false };
}
