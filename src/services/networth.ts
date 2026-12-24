import type { Company } from '../types';
import { NIFTY500 } from '../data/nifty500';
import { calcPosition, costEvents } from './portfolio';

/**
 * Everything the Portfolio charts show, as pure functions of the user's own
 * purchases. "Net worth" here is money INVESTED (quantity x purchase price):
 * These charts are COST based (what the user paid). Market value comes from
 * services/prices.ts, which uses delayed prices from a scheduled snapshot.
 */

const DAY = 24 * 3600 * 1000;
const paise = (rupees: number) => Math.round(rupees * 100);

export interface Purchase {
  /** Epoch ms; null when the user left the date empty. */
  at: number | null;
  /** Integer paise. */
  amount: number;
  symbol: string;
}

export function purchasesOf(companies: readonly Company[]): Purchase[] {
  const out: Purchase[] = [];
  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    for (const t of c.transactions) {
      if (t.side === 'SELL' || !(t.quantity > 0) || !(t.price >= 0)) continue;
      const at = t.date ? Date.parse(t.date) : NaN;
      out.push({ at: Number.isNaN(at) ? null : at, amount: Math.round(paise(t.price) * t.quantity), symbol: c.symbol });
    }
  }
  return out;
}

/**
 * Changes to the cost of what you hold, for the growth chart: each purchase adds its cost and each sale removes
 * the cost of the shares sold (oldest first), so the line ends at what the shares you still hold cost.
 */
export function costChangesOf(companies: readonly Company[]): Purchase[] {
  const out: Purchase[] = [];
  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    for (const e of costEvents(c.transactions)) {
      const at = e.date ? Date.parse(e.date) : NaN;
      out.push({ at: Number.isNaN(at) ? null : at, amount: e.paise, symbol: c.symbol });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Timeline of money invested
// ---------------------------------------------------------------------------

export interface TimelinePoint {
  /** Epoch ms. */
  t: number;
  /** Total invested up to and including t, in rupees. */
  invested: number;
}

export interface Timeline {
  points: TimelinePoint[];
  /** Purchases without a date; they are counted at the first dated purchase. */
  undated: number;
  firstAt: number | null;
}

/** Cumulative invested amount, one point per purchase day, ending today. */
export function buildTimeline(purchases: readonly Purchase[], now: number): Timeline {
  const dated = purchases.filter((p): p is Purchase & { at: number } => p.at !== null && p.at <= now + DAY);
  const undatedList = purchases.filter((p) => p.at === null);
  const undatedAmount = undatedList.reduce((s, p) => s + p.amount, 0);
  if (!dated.length && !undatedList.length) return { points: [], undated: 0, firstAt: null };

  const firstAt = dated.length ? Math.min(...dated.map((p) => p.at)) : now;
  const events = [...dated.map((p) => ({ t: p.at, amount: p.amount })), ...(undatedAmount ? [{ t: firstAt, amount: undatedAmount }] : [])].sort((a, b) => a.t - b.t);

  const points: TimelinePoint[] = [];
  let running = 0;
  for (const e of events) {
    running += e.amount;
    const last = points[points.length - 1];
    if (last && last.t === e.t) last.invested = running / 100;
    else points.push({ t: e.t, invested: running / 100 });
  }
  const last = points[points.length - 1] as TimelinePoint;
  if (last.t < now) points.push({ t: now, invested: last.invested });
  return { points, undated: undatedList.length, firstAt };
}

export type RangeKey = '6M' | '1Y' | 'ALL';
export const RANGE_LABEL: Record<RangeKey, string> = { '6M': '6 months', '1Y': '1 year', ALL: 'All time' };

/** Clip the timeline to a window, carrying the value that was already invested at the window start. */
export function clipTimeline(points: readonly TimelinePoint[], range: RangeKey, now: number): TimelinePoint[] {
  if (range === 'ALL' || points.length === 0) return [...points];
  const start = now - (range === '6M' ? 183 : 365) * DAY;
  if ((points[0] as TimelinePoint).t >= start) return [...points];
  const before = [...points].reverse().find((p) => p.t < start);
  const inside = points.filter((p) => p.t >= start);
  return [{ t: start, invested: before?.invested ?? 0 }, ...inside];
}

// ---------------------------------------------------------------------------
// Monthly contributions and consistency
// ---------------------------------------------------------------------------

export interface MonthBucket {
  key: string; // YYYY-MM
  label: string; // "Mar 25"
  amount: number; // rupees
  count: number;
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The last `months` calendar months (oldest first, current month last). Undated purchases are not placed. */
export function monthlyContributions(purchases: readonly Purchase[], now: number, months = 12): MonthBucket[] {
  const today = new Date(now);
  const buckets: MonthBucket[] = [];
  const index = new Map<string, MonthBucket>();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const b: MonthBucket = { key: monthKey(d), label: `${MONTHS[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`, amount: 0, count: 0 };
    buckets.push(b);
    index.set(b.key, b);
  }
  const cents = new Map<string, number>();
  for (const p of purchases) {
    if (p.at === null) continue;
    const k = monthKey(new Date(p.at));
    const b = index.get(k);
    if (!b) continue;
    cents.set(k, (cents.get(k) ?? 0) + p.amount);
    b.count++;
  }
  for (const b of buckets) b.amount = (cents.get(b.key) ?? 0) / 100;
  return buckets;
}

/**
 * Consecutive calendar months with at least one purchase. The current month
 * may still be empty without breaking the run (it is not over yet).
 */
export function investingStreak(purchases: readonly Purchase[], now: number): number {
  const months = new Set(purchases.filter((p) => p.at !== null).map((p) => monthKey(new Date(p.at as number))));
  const today = new Date(now);
  let offset = months.has(monthKey(today)) ? 0 : 1;
  let streak = 0;
  for (;;) {
    const d = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    if (!months.has(monthKey(d))) break;
    streak++;
    offset++;
  }
  return streak;
}

/** Whole months from the first dated purchase to now (0 within the first month). */
export function monthsInvesting(firstAt: number | null, now: number): number {
  if (firstAt === null) return 0;
  const a = new Date(firstAt);
  const b = new Date(now);
  return Math.max(0, (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth()));
}

// ---------------------------------------------------------------------------
// Milestones
// ---------------------------------------------------------------------------

export const MILESTONES = [10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000, 100_000_000] as const;

export interface MilestoneProgress {
  reached: number[];
  previous: number;
  next: number | null;
  /** 0..1 progress from `previous` to `next`; 1 when everything is reached. */
  fraction: number;
  remaining: number;
}

export function milestoneProgress(total: number): MilestoneProgress {
  const reached = MILESTONES.filter((m) => total >= m);
  const next = MILESTONES.find((m) => total < m) ?? null;
  const previous = reached.length ? (reached[reached.length - 1] as number) : 0;
  if (next === null) return { reached: [...reached], previous, next, fraction: 1, remaining: 0 };
  return { reached: [...reached], previous, next, fraction: Math.min(1, Math.max(0, (total - previous) / (next - previous))), remaining: next - total };
}

// ---------------------------------------------------------------------------
// Allocation
// ---------------------------------------------------------------------------

export type AllocationBy = 'company' | 'sector';

export interface Slice {
  key: string;
  label: string;
  amount: number;
  share: number; // 0..1
}

const industryBySymbol = new Map(NIFTY500.map(([sym, , ind]) => [sym.toUpperCase(), ind]));

/** `valueOf` lets the caller weigh holdings by current value instead of cost (rupees). */
export function allocation(companies: readonly Company[], by: AllocationBy, valueOf?: (c: Company) => number): Slice[] {
  const totals = new Map<string, { label: string; cents: number }>();
  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    let cents = 0;
    if (valueOf) cents = paise(valueOf(c));
    else cents = paise(calcPosition(c.transactions).invested);
    if (!(cents > 0)) continue;
    const label = by === 'company' ? c.name : (industryBySymbol.get(c.symbol.toUpperCase()) ?? 'Other');
    const key = by === 'company' ? c.symbol : label;
    const cur = totals.get(key) ?? { label, cents: 0 };
    cur.cents += cents;
    totals.set(key, cur);
  }
  const sum = [...totals.values()].reduce((s, v) => s + v.cents, 0);
  return [...totals.entries()]
    .map(([key, v]) => ({ key, label: v.label, amount: v.cents / 100, share: sum ? v.cents / sum : 0 }))
    .sort((a, b) => b.amount - a.amount || a.label.localeCompare(b.label));
}

// ---------------------------------------------------------------------------
// Number formatting for axes and headlines (Indian grouping)
// ---------------------------------------------------------------------------

/** 1,50,000 -> "₹1.5L"; 2,50,00,000 -> "₹2.5Cr"; 12,500 -> "₹12.5K". */
export function formatInrCompact(value: number): string {
  const v = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const trim = (n: number) => String(Number(n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)));
  if (v >= 1e7) return `${sign}\u20B9${trim(v / 1e7)}Cr`;
  if (v >= 1e5) return `${sign}\u20B9${trim(v / 1e5)}L`;
  if (v >= 1e3) return `${sign}\u20B9${trim(v / 1e3)}K`;
  return `${sign}\u20B9${Math.round(v)}`;
}

/** Whole rupees with Indian grouping: ₹1,25,000. */
export function formatInrWhole(value: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Axis with round tick values: 0, step, 2*step ... where step is 1, 2, 2.5 or 5
 * times a power of ten, so labels read ₹50K / ₹1L / ₹1.5L rather than ₹85K / ₹1.7L.
 */
export function niceScale(max: number, target = 4): { max: number; ticks: number[] } {
  if (!(max > 0)) return { max: 1, ticks: [0, 1] };
  const raw = max / target;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10] as const).map((m) => m * pow).find((s) => s >= raw) as number;
  const n = Math.ceil(max / step - 1e-9);
  return { max: n * step, ticks: Array.from({ length: n + 1 }, (_, i) => i * step) };
}

/** "+₹8,000" / "−₹800" (a real minus sign, so gain vs loss never rests on colour alone). */
export function formatSignedInr(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '\u2212' : '';
  return `${sign}${formatInrWhole(Math.abs(value))}`;
}

/** 0.19 -> "+19.0%"; -0.016 -> "−1.6%". */
export function formatSignedPct(fraction: number): string {
  const v = fraction * 100;
  const sign = v > 0 ? '+' : v < 0 ? '\u2212' : '';
  return `${sign}${Math.abs(v).toFixed(1)}%`;
}
