import type { Company, NewsEvent } from '../types';
import type { ActionsFile, CorporateAction } from './actions';
import { describeAction, recentActions } from './actions';
import { calcPosition } from './portfolio';
import type { PricesFile } from './prices';

/**
 * Daily Portfolio Pulse: which of YOUR holdings moved the day's value the most, in rupees, with the related
 * headlines and any split or bonus notice. Pure arithmetic over the delayed price snapshot, your purchases and
 * the news files already on this site. No advice.
 */

const DAY = 24 * 3600 * 1000;
/** A move at least this big (in %) with no headline found gets a "no news found" tag. */
export const UNEXPLAINED_PCT = 3;
/** Beyond this a one-day move is almost always a data problem or an unflagged corporate action. */
const IMPLAUSIBLE_PCT = 40;

export interface PulseHeadline {
  headline: string;
  url: string;
  sourceName: string;
  publishedAt: string;
}

export interface PulseRow {
  /** The company's id in the user's list (used for the company page link). */
  id: string;
  symbol: string;
  name: string;
  /** Shares counted in the day's move (purchases made on the trading day itself are left out). */
  quantity: number;
  price: number;
  prevClose: number;
  changePct: number;
  /** Rupees: counted shares x (price - previous close). */
  impact: number;
  /** This holding's share (0 to 1) of all the day's gains if it rose, or of all the day's losses if it fell. */
  shareOfTotal: number | null;
  headlines: PulseHeadline[];
  /** Direct stories in the last 48 hours, however many were listed. */
  headlineCount: number;
  /** A big move with no headline found in our sources. */
  unexplained: boolean;
}

export type PulseSkipReason = 'no-price' | 'no-prev-close' | 'bought-today' | 'corporate-action' | 'implausible';

export interface PulseSkip {
  id: string;
  symbol: string;
  name: string;
  reason: PulseSkipReason;
  /** Human-readable detail, e.g. "2:1 split or bonus on 12 Dec". */
  detail: string;
}

export interface Pulse {
  /** Ranked by absolute impact, biggest first. */
  rows: PulseRow[];
  up: PulseRow[];
  down: PulseRow[];
  /** Sum of the ranked rows' impacts, or null when none could be ranked. */
  total: number | null;
  /** total as a fraction of the ranked rows' value at the previous close; null when there is none. */
  totalPct: number | null;
  skipped: PulseSkip[];
  /** Exchange time of the prices (falls back to when the file was built). */
  asOf: string | null;
  /** Owned companies with shares, ranked or not. */
  holdings: number;
}

/** "YYYY-MM-DD" of an instant in India time, which is the trading day for NSE prices. */
export function istDay(iso: string): string {
  return new Date(Date.parse(iso) + 330 * 60000).toISOString().slice(0, 10);
}

/**
 * Shares held through the whole of the trading day: purchases dated on or after that day are left out (they
 * did not take the full move). A purchase with no date is counted.
 */
export function sharesHeldBefore(company: Pick<Company, 'transactions'>, day: string): { counted: number; total: number } {
  // Purchases and sales both count, in date order: a share sold before the trading day did not take that day's move.
  const before = company.transactions.filter((t) => {
    const d = t.date?.trim().slice(0, 10);
    return !d || d < day;
  });
  return { counted: calcPosition(before).quantity, total: calcPosition(company.transactions).quantity };
}

const IMPORTANCE_RANK: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

/** Up to `limit` direct stories for a symbol in the last 48 hours, most important first, then newest. */
export function headlinesFor(events: readonly NewsEvent[], symbol: string, now: number, limit = 2): { list: PulseHeadline[]; count: number } {
  const sym = symbol.toUpperCase();
  const mine = events.filter((e) => e.relevance === 'direct' && e.symbols.some((s) => s.toUpperCase() === sym) && now - Date.parse(e.publishedAt) <= 2 * DAY);
  mine.sort((a, b) => (IMPORTANCE_RANK[a.importance] ?? 9) - (IMPORTANCE_RANK[b.importance] ?? 9) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const list = mine.slice(0, limit).map((e) => {
    const first = e.items[0];
    return { headline: e.headline, url: first?.url ?? '', sourceName: e.sourceNames[0] ?? first?.sourceName ?? '', publishedAt: e.publishedAt };
  });
  return { list: list.filter((h) => h.url), count: mine.length };
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export function buildPulse(
  companies: readonly Company[],
  prices: PricesFile | null,
  actions: ActionsFile | null,
  events: readonly NewsEvent[],
  now: number,
  perSide = 3
): Pulse {
  const asOf = prices ? (prices.marketTime ?? prices.generatedAt) : null;
  const day = asOf ? istDay(asOf) : null;
  const ranked: PulseRow[] = [];
  const skipped: PulseSkip[] = [];
  let holdings = 0;

  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    const held = sharesHeldBefore(c, '9999-12-31');
    if (held.total <= 0) continue;
    holdings++;
    const sym = c.symbol.toUpperCase();
    const skip = (reason: PulseSkipReason, detail: string) => skipped.push({ id: c.id, symbol: sym, name: c.name, reason, detail });
    const quote = c.exchange === 'NSE' ? prices?.quotes[sym] : undefined;
    if (!quote) {
      skip('no-price', 'No delayed price for this company.');
      continue;
    }
    if (quote.prevClose === null) {
      skip('no-prev-close', 'No previous close, so no day change.');
      continue;
    }
    const action: CorporateAction | undefined = recentActions(actions, sym, now)[0];
    if (action) {
      skip('corporate-action', `${describeAction(action)} on ${shortDay(action.date)}: the price change can be mechanical, so it is not counted.`);
      continue;
    }
    const changePct = (quote.price / quote.prevClose - 1) * 100;
    if (Math.abs(changePct) > IMPLAUSIBLE_PCT) {
      skip('implausible', `A ${changePct.toFixed(0)}% one-day move looks like a data problem, so it is not counted.`);
      continue;
    }
    const { counted } = day ? sharesHeldBefore(c, day) : { counted: held.total };
    if (counted <= 0) {
      skip('bought-today', 'Bought on the trading day, so it is not counted in that day\'s move.');
      continue;
    }
    const impact = Math.round(counted * (quote.price - quote.prevClose) * 100) / 100;
    const news = headlinesFor(events, sym, now);
    ranked.push({
      id: c.id,
      symbol: sym,
      name: c.name,
      quantity: counted,
      price: quote.price,
      prevClose: quote.prevClose,
      changePct,
      impact,
      shareOfTotal: null,
      headlines: news.list,
      headlineCount: news.count,
      unexplained: Math.abs(changePct) >= UNEXPLAINED_PCT && news.count === 0,
    });
  }

  ranked.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  const total = ranked.length ? Math.round(ranked.reduce((s, r) => s + r.impact, 0) * 100) / 100 : null;
  const gains = ranked.filter((r) => r.impact > 0).reduce((s, r) => s + r.impact, 0);
  const losses = ranked.filter((r) => r.impact < 0).reduce((s, r) => s + r.impact, 0);
  for (const r of ranked) r.shareOfTotal = r.impact > 0 && gains > 0 ? r.impact / gains : r.impact < 0 && losses < 0 ? r.impact / losses : null;
  const base = ranked.reduce((s, r) => s + r.quantity * r.prevClose, 0);
  return {
    rows: ranked,
    up: ranked.filter((r) => r.impact > 0).slice(0, perSide),
    down: ranked.filter((r) => r.impact < 0).slice(0, perSide),
    total,
    totalPct: total !== null && base > 0 ? total / base : null,
    skipped,
    asOf,
    holdings,
  };
}
