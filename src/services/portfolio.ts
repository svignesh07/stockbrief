import type { Company, Transaction } from '../types';

export interface Position {
  /** Shares still held after any sales. */
  quantity: number;
  /** Cost of the shares still held, in INR (the oldest shares are treated as sold first). */
  invested: number;
  /** Weighted average cost of the shares still held, in INR; 0 when there are none. */
  averagePrice: number;
  /** Purchases and sales counted. */
  transactionCount: number;
  /** Gain or loss locked in by sales: proceeds minus the cost of the shares sold, in INR. */
  realized: number;
  soldQuantity: number;
  /** Money received from sales, in INR. */
  proceeds: number;
  /** Shares that sales claim beyond what the purchases cover (a records problem; 0 when consistent). */
  oversold: number;
}

/** What calcPosition needs from a record. A missing side means a purchase. */
export type TxLike = Pick<Transaction, 'quantity' | 'price'> & Partial<Pick<Transaction, 'date' | 'side'>>;

const toPaise = (rupees: number) => Math.round(rupees * 100);

/**
 * The order records are replayed in: undated purchases first (they are assumed oldest), then dated records by
 * date with purchases before sales on the same day, then undated sales last. Ties keep entry order.
 */
function replayOrder<T extends TxLike>(txs: readonly T[]): T[] {
  const rank = (t: T): [number, number, number] => {
    const sell = t.side === 'SELL' ? 1 : 0;
    const d = t.date ? Date.parse(t.date) : NaN;
    if (Number.isNaN(d)) return [sell ? 2 : 0, 0, sell];
    return [1, d, sell];
  };
  return txs
    .map((t, i) => ({ t, i, r: rank(t) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2] || a.i - b.i)
    .map((x) => x.t);
}

/**
 * Position from purchases and sales. Sales use up the oldest shares first (FIFO), so the cost left behind is
 * the cost of what you still hold, and the difference on what was sold is the realized gain. Money is summed in
 * integer paise to avoid floating-point drift (e.g. 0.1 + 0.2). With no sales this is the plain weighted average.
 * This is the user's own record, not a live market valuation.
 */
/** One change to the cost of what you hold: a purchase adds its cost, a sale removes the cost of the shares sold. */
export interface CostEvent {
  /** ISO date, or empty for an undated record. */
  date: string;
  /** Integer paise; negative for a sale. */
  paise: number;
}

export function calcPosition(transactions: readonly TxLike[]): Position {
  return replay(transactions).position;
}

/** The cost of your holding over time: one event per purchase (+cost) and per sale (-cost of the shares sold). */
export function costEvents(transactions: readonly TxLike[]): CostEvent[] {
  return replay(transactions).events;
}

function replay(transactions: readonly TxLike[]): { position: Position; events: CostEvent[] } {
  const events: CostEvent[] = [];
  const lots: Array<{ qty: number; paise: number }> = [];
  let count = 0;
  let proceedsPaise = 0;
  let costSoldPaise = 0;
  let sold = 0;
  let oversold = 0;
  for (const t of replayOrder(transactions)) {
    if (!Number.isFinite(t.quantity) || !Number.isFinite(t.price) || t.quantity <= 0 || t.price < 0) continue;
    count++;
    const when = t.date?.trim() ?? '';
    if (t.side !== 'SELL') {
      const paise = Math.round(toPaise(t.price) * t.quantity);
      lots.push({ qty: t.quantity, paise });
      events.push({ date: when, paise });
      continue;
    }
    const costBefore = costSoldPaise;
    let need = t.quantity;
    proceedsPaise += Math.round(toPaise(t.price) * t.quantity);
    sold += t.quantity;
    while (need > 1e-9 && lots.length) {
      const lot = lots[0] as { qty: number; paise: number };
      if (lot.qty <= need + 1e-9) {
        costSoldPaise += lot.paise;
        need -= lot.qty;
        lots.shift();
      } else {
        const cost = Math.round((lot.paise * need) / lot.qty);
        costSoldPaise += cost;
        lot.paise -= cost;
        lot.qty -= need;
        need = 0;
      }
    }
    events.push({ date: when, paise: -(costSoldPaise - costBefore) });
    if (need > 1e-9) {
      oversold += need;
      // Sale proceeds beyond the shares on record have no cost to match, so they are not counted as a gain.
      proceedsPaise -= Math.round(toPaise(t.price) * need);
      sold -= need;
    }
  }
  const quantity = lots.reduce((s, l) => s + l.qty, 0);
  const paise = lots.reduce((s, l) => s + l.paise, 0);
  const position: Position = {
    quantity: Math.round(quantity * 1e6) / 1e6,
    invested: paise / 100,
    averagePrice: quantity > 0 ? Math.round(paise / quantity) / 100 : 0,
    transactionCount: count,
    realized: (proceedsPaise - costSoldPaise) / 100,
    soldQuantity: Math.round(sold * 1e6) / 1e6,
    proceeds: proceedsPaise / 100,
    oversold: Math.round(oversold * 1e6) / 1e6,
  };
  return { position, events };
}

export interface PortfolioTotals {
  /** Owned companies you still hold shares in. */
  holdings: number;
  /** Owned companies you have sold completely. */
  closed: number;
  /** Cost of the shares you still hold. */
  totalInvested: number;
  totalShares: number;
  /** Gain or loss locked in by all your sales, in INR. */
  realized: number;
  /** Money received from all sales, in INR. */
  proceeds: number;
}

export function portfolioTotals(companies: readonly Company[]): PortfolioTotals {
  let paise = 0;
  let shares = 0;
  let realized = 0;
  let proceeds = 0;
  let holdings = 0;
  let closed = 0;
  for (const c of companies) {
    if (c.status !== 'OWNED') continue;
    const p = calcPosition(c.transactions);
    paise += toPaise(p.invested);
    shares += p.quantity;
    realized += toPaise(p.realized);
    proceeds += toPaise(p.proceeds);
    if (p.quantity > 0) holdings++;
    else if (p.soldQuantity > 0) closed++;
  }
  return { holdings, closed, totalInvested: paise / 100, totalShares: shares, realized: realized / 100, proceeds: proceeds / 100 };
}

export interface TransactionInput {
  date: string;
  quantity: string | number;
  price: string | number;
  /** 'SELL' for a sale; anything else is a purchase. */
  side?: 'BUY' | 'SELL';
}

export type ValidTransaction = { date: string; quantity: number; price: number; side?: 'SELL' };

export function validateTransaction(input: TransactionInput): { ok: true; value: ValidTransaction } | { ok: false; error: string } {
  const sale = input.side === 'SELL';
  const quantity = typeof input.quantity === 'number' ? input.quantity : Number(String(input.quantity).trim());
  const price = typeof input.price === 'number' ? input.price : Number(String(input.price).trim());
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: sale ? 'Shares sold must be a number greater than 0.' : 'Quantity must be a number greater than 0.' };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'Price must be a number greater than 0.' };
  const date = input.date.trim();
  if (date) {
    const t = Date.parse(date);
    if (Number.isNaN(t)) return { ok: false, error: `${sale ? 'Sale' : 'Purchase'} date is not a valid date.` };
    if (t > Date.now() + 24 * 3600 * 1000) return { ok: false, error: `${sale ? 'Sale' : 'Purchase'} date cannot be in the future.` };
  }
  return { ok: true, value: sale ? { date, quantity, price, side: 'SELL' } : { date, quantity, price } };
}

/**
 * Would recording this sale sell more shares than your purchases cover? Returns an error message, or null when it
 * is fine. `editingId` leaves out the record being edited. The check replays every record in date order, so a sale
 * dated before a purchase is rejected too.
 */
export function checkSale(existing: readonly Transaction[], sale: { date: string; quantity: number; price: number }, editingId?: string): string | null {
  const others = existing.filter((t) => t.id !== editingId);
  const base = calcPosition(others);
  const after = calcPosition([...others, { ...sale, side: 'SELL' as const }]);
  if (after.oversold <= base.oversold + 1e-9) return null;
  // What you could have sold on that day: everything recorded on or before it (undated records count as earlier).
  const asOf = sale.date ? calcPosition(others.filter((t) => !t.date || t.date <= sale.date)).quantity : base.quantity;
  const n = (v: number) => String(Math.round(v * 1e4) / 1e4);
  return asOf > 0
    ? `You can sell at most ${n(asOf)} ${asOf === 1 ? 'share' : 'shares'}${sale.date ? ' on that date' : ''}, going by the purchases you recorded. Add the missing purchase first if you hold more.`
    : 'You have no recorded shares to sell on that date. Add the purchase first.';
}

export interface CompanyInput {
  name: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
}

export function validateCompany(input: CompanyInput, existing: readonly Company[], editingId?: string): string | null {
  const name = input.name.trim();
  const symbol = input.symbol.trim().toUpperCase();
  if (name.length < 2) return 'Enter the company name.';
  if (!/^[A-Z0-9&.\-]{1,20}$/.test(symbol)) return 'Symbol should be 1-20 letters/digits, e.g. MAHABANK.';
  const clash = existing.find((c) => c.id !== editingId && c.symbol.toUpperCase() === symbol && c.exchange === input.exchange);
  if (clash) return `${symbol} is already in your list as ${clash.name}.`;
  return null;
}

export function splitList(text: string): string[] {
  return [...new Set(text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))];
}

/** "https://www.OlaElectric.com/about" -> "olaelectric.com"; null when it is not a plain domain. */
export function normalizeDomain(input: string): string | null {
  let d = input.trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').split(/[/?#]/)[0] ?? '';
  return /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(d) ? d : null;
}
