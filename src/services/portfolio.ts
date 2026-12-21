import type { Company, Transaction } from '../types';

export interface Position {
  quantity: number;
  /** Total invested in INR (sum of quantity x price over all purchases). */
  invested: number;
  /** Weighted average purchase price in INR; 0 when there are no shares. */
  averagePrice: number;
  transactionCount: number;
}

const toPaise = (rupees: number) => Math.round(rupees * 100);

/**
 * Weighted-average cost of all purchase transactions. Money is summed in
 * integer paise to avoid floating-point drift (e.g. 0.1 + 0.2).
 * This is PURCHASE data only: it is not a live market valuation.
 */
export function calcPosition(transactions: readonly Pick<Transaction, 'quantity' | 'price'>[]): Position {
  let quantity = 0;
  let paise = 0;
  let count = 0;
  for (const t of transactions) {
    if (!Number.isFinite(t.quantity) || !Number.isFinite(t.price) || t.quantity <= 0 || t.price < 0) continue;
    quantity += t.quantity;
    paise += Math.round(toPaise(t.price) * t.quantity);
    count++;
  }
  const invested = paise / 100;
  const averagePrice = quantity > 0 ? Math.round(paise / quantity) / 100 : 0;
  return { quantity, invested, averagePrice, transactionCount: count };
}

export interface PortfolioTotals {
  holdings: number;
  totalInvested: number;
  totalShares: number;
}

export function portfolioTotals(companies: readonly Company[]): PortfolioTotals {
  const owned = companies.filter((c) => c.status === 'OWNED');
  let paise = 0;
  let shares = 0;
  for (const c of owned) {
    const p = calcPosition(c.transactions);
    paise += toPaise(p.invested);
    shares += p.quantity;
  }
  return { holdings: owned.length, totalInvested: paise / 100, totalShares: shares };
}

export interface TransactionInput {
  date: string;
  quantity: string | number;
  price: string | number;
}

export function validateTransaction(input: TransactionInput): { ok: true; value: { date: string; quantity: number; price: number } } | { ok: false; error: string } {
  const quantity = typeof input.quantity === 'number' ? input.quantity : Number(String(input.quantity).trim());
  const price = typeof input.price === 'number' ? input.price : Number(String(input.price).trim());
  if (!Number.isFinite(quantity) || quantity <= 0) return { ok: false, error: 'Quantity must be a number greater than 0.' };
  if (!Number.isFinite(price) || price <= 0) return { ok: false, error: 'Price must be a number greater than 0.' };
  const date = input.date.trim();
  if (date) {
    const t = Date.parse(date);
    if (Number.isNaN(t)) return { ok: false, error: 'Purchase date is not a valid date.' };
    if (t > Date.now() + 24 * 3600 * 1000) return { ok: false, error: 'Purchase date cannot be in the future.' };
  }
  return { ok: true, value: { date, quantity, price } };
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
