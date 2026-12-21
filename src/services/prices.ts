import type { Company } from '../types';
import { calcPosition } from './portfolio';
import { lastMarketClose } from './marketHours';

/** Shape of public/data/prices.json, written by scripts/fetch-prices.ts. */
export interface Quote {
  price: number;
  prevClose: number | null;
}

export interface PricesFile {
  generatedAt: string;
  /** Latest exchange timestamp among the quotes (ISO). */
  marketTime: string | null;
  quotes: Record<string, Quote>;
}

export function parsePricesFile(json: unknown): PricesFile | null {
  if (typeof json !== 'object' || json === null) return null;
  const j = json as Partial<PricesFile>;
  if (typeof j.generatedAt !== 'string' || typeof j.quotes !== 'object' || j.quotes === null) return null;
  const quotes: Record<string, Quote> = {};
  for (const [sym, q] of Object.entries(j.quotes)) {
    if (typeof q !== 'object' || q === null) continue;
    const price = (q as Quote).price;
    const prev = (q as Quote).prevClose;
    if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) continue;
    quotes[sym.toUpperCase()] = { price, prevClose: typeof prev === 'number' && Number.isFinite(prev) && prev > 0 ? prev : null };
  }
  return { generatedAt: j.generatedAt, marketTime: typeof j.marketTime === 'string' ? j.marketTime : null, quotes };
}

export interface HoldingValue {
  symbol: string;
  quantity: number;
  invested: number;
  /** Latest price, or null when none is available (then `value` falls back to cost). */
  price: number | null;
  value: number;
  gain: number;
  gainPct: number | null;
  /** Change since the previous close, in rupees; null without a previous close. */
  dayChange: number | null;
}

export interface PortfolioValue {
  holdings: Map<string, HoldingValue>;
  invested: number;
  /** Market value of priced holdings plus the cost of unpriced ones. */
  currentValue: number;
  /** currentValue - invested (unpriced holdings contribute 0). */
  gain: number;
  /** Gain as a share of the cost of the PRICED holdings; null when nothing is priced. */
  gainPct: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  priced: number;
  unpriced: number;
  /** Exchange time of the prices (falls back to when the file was built). */
  asOf: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Today's value of the user's OWNED holdings. Only NSE symbols are priced; anything
 * without a quote is counted at cost and flagged, so the total is never silently wrong.
 */
export function valuePortfolio(companies: readonly Company[], prices: PricesFile | null): PortfolioValue {
  const holdings = new Map<string, HoldingValue>();
  let invested = 0;
  let currentValue = 0;
  let pricedCost = 0;
  let gain = 0;
  let dayChange = 0;
  let dayBase = 0;
  let haveDay = false;
  let priced = 0;
  let unpriced = 0;

  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    const pos = calcPosition(c.transactions);
    if (pos.quantity <= 0) continue;
    const quote = c.exchange === 'NSE' ? prices?.quotes[c.symbol.toUpperCase()] : undefined;
    let h: HoldingValue;
    if (quote) {
      const value = round2(pos.quantity * quote.price);
      const day = quote.prevClose !== null ? round2(pos.quantity * (quote.price - quote.prevClose)) : null;
      h = { symbol: c.symbol, quantity: pos.quantity, invested: pos.invested, price: quote.price, value, gain: round2(value - pos.invested), gainPct: pos.invested > 0 ? (value - pos.invested) / pos.invested : null, dayChange: day };
      priced++;
      pricedCost += pos.invested;
      if (day !== null && quote.prevClose !== null) {
        haveDay = true;
        dayChange += day;
        dayBase += pos.quantity * quote.prevClose;
      }
    } else {
      h = { symbol: c.symbol, quantity: pos.quantity, invested: pos.invested, price: null, value: pos.invested, gain: 0, gainPct: null, dayChange: null };
      unpriced++;
    }
    holdings.set(c.symbol.toUpperCase(), h);
    invested += pos.invested;
    currentValue += h.value;
    gain += h.gain;
  }

  return {
    holdings,
    invested: round2(invested),
    currentValue: round2(currentValue),
    gain: round2(gain),
    gainPct: priced > 0 && pricedCost > 0 ? gain / pricedCost : null,
    dayChange: haveDay ? round2(dayChange) : null,
    dayChangePct: haveDay && dayBase > 0 ? dayChange / dayBase : null,
    priced,
    unpriced,
    asOf: prices ? (prices.marketTime ?? prices.generatedAt) : null,
  };
}

/** True when the prices predate the last market close (e.g. the workflow has not refreshed them yet). */
export function pricesAreStale(prices: PricesFile | null, now: number): boolean {
  if (!prices) return false;
  const at = Date.parse(prices.marketTime ?? prices.generatedAt);
  if (Number.isNaN(at)) return true;
  return at < lastMarketClose(now) - 60 * 60 * 1000;
}
