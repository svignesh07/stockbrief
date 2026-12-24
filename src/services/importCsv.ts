import type { Company } from '../types';
import { NIFTY500 } from '../data/nifty500';
import { checkSale } from './portfolio';

/**
 * Import purchases (and sales) from a broker's CSV export. Everything happens in the browser: the file is read
 * here, shown back to the user for review, and nothing is uploaded. The functions are pure so they can be tested.
 */

// ---------------------------------------------------------------------------
// CSV text -> table
// ---------------------------------------------------------------------------

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  delimiter: string;
  /** True when the first line did not look like a header, so generic column names were made up. */
  headerless: boolean;
}

/** The delimiter used by the first line, ignoring anything inside quotes. */
function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0, '|': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && ch in counts) counts[ch] = (counts[ch] ?? 0) + 1;
  }
  return (Object.entries(counts).sort((a, b) => b[1] - a[1])[0] as [string, number])[0];
}

/** Splits CSV text into rows of cells: quotes, doubled quotes, any line ending and a leading byte-order mark. */
export function splitCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}

const looksLikeData = (cells: string[]) => cells.some((c) => /^[\s₹]*-?[\d,]+(\.\d+)?\s*$/.test(c)) && !cells.some((c) => /qty|quantity|price|symbol|instrument|name|date/i.test(c));

export function parseTable(text: string): ParsedTable | { error: string } {
  if (!text.trim()) return { error: 'The file is empty.' };
  const delimiter = detectDelimiter(text);
  const all = splitCsv(text, delimiter);
  if (all.length < 2 && !(all.length === 1 && looksLikeData(all[0] as string[]))) return { error: 'No rows found. Export your holdings or trades from your broker as CSV and try again.' };
  if (all.length > 5000) return { error: 'That file has more than 5,000 rows. Import it in smaller parts.' };
  const first = all[0] as string[];
  const headerless = looksLikeData(first);
  const width = Math.max(...all.map((r) => r.length));
  const headers = headerless ? Array.from({ length: width }, (_, i) => `Column ${i + 1}`) : Array.from({ length: width }, (_, i) => first[i] || `Column ${i + 1}`);
  return { headers, rows: headerless ? all : all.slice(1), delimiter, headerless };
}

// ---------------------------------------------------------------------------
// Which column is which
// ---------------------------------------------------------------------------

export type Field = 'symbol' | 'name' | 'quantity' | 'price' | 'date' | 'side';
export type Mapping = Partial<Record<Field, number>>;
export const FIELD_LABEL: Record<Field, string> = {
  symbol: 'Symbol',
  name: 'Company name',
  quantity: 'Quantity',
  price: 'Price per share',
  date: 'Date',
  side: 'Buy or sell',
};

const SYNONYMS: Record<Field, string[]> = {
  symbol: ['symbol', 'tradingsymbol', 'instrument', 'scripsymbol', 'stocksymbol', 'securitysymbol', 'ticker', 'scrip', 'code'],
  name: ['stockname', 'companyname', 'company', 'scripname', 'securityname', 'instrumentname', 'name'],
  quantity: ['quantity', 'qty', 'netqty', 'quantityavailable', 'totalqty', 'holdingqty', 'noofshares', 'shares', 'qtyavailable'],
  price: ['averagebuyprice', 'averagepurchaseprice', 'avgcost', 'averagecost', 'avgbuyprice', 'averageprice', 'avgprice', 'buyaverage', 'buyprice', 'purchaseprice', 'costprice', 'tradeprice', 'price'],
  date: ['tradedate', 'purchasedate', 'buydate', 'transactiondate', 'executiondate', 'orderexecutiontime', 'date'],
  side: ['tradetype', 'buysell', 'transactiontype', 'side', 'action', 'type'],
};

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Best guess for each field from the column headers. A column is used for at most one field. */
export function suggestMapping(headers: readonly string[]): Mapping {
  const keys = headers.map(key);
  const used = new Set<number>();
  const out: Mapping = {};
  for (const field of ['symbol', 'quantity', 'price', 'date', 'side', 'name'] as Field[]) {
    for (const syn of SYNONYMS[field]) {
      const i = keys.findIndex((k, idx) => k === syn && !used.has(idx));
      if (i >= 0) {
        out[field] = i;
        used.add(i);
        break;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cells -> values
// ---------------------------------------------------------------------------

/** "₹1,23,456.78", "Rs. 99", "(5)" -> number; NaN when it is not a plain number. */
export function parseAmount(s: string): number {
  const t = s.replace(/[₹\s]|rs\.?|inr/gi, '').replace(/,/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const iso = (y: number, m: number, d: number): string | null => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** A date in the usual broker layouts as YYYY-MM-DD. Day comes before month (Indian order). null when not understood. */
export function parseDate(s: string): string | null {
  const t = s.trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?\s*(am|pm)?$/i, '');
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(t);
  if (m) return iso(m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{1,2})[-/. ]([a-z]{3})[a-z]*[-/. ,]*(\d{2}|\d{4})$/i.exec(t);
  if (m && MONTHS[m[2]!.toLowerCase()]) return iso(m[3]!.length === 2 ? 2000 + Number(m[3]) : Number(m[3]), MONTHS[m[2]!.toLowerCase()] as number, Number(m[1]));
  return null;
}

// ---------------------------------------------------------------------------
// Matching companies
// ---------------------------------------------------------------------------

const normName = (n: string) =>
  n
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\b(ltd|limited|pvt|private|the)\b\.?/g, ' ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const BY_SYMBOL = new Map(NIFTY500.map(([sym, name]) => [sym.toUpperCase(), name]));
const BY_NAME = new Map(NIFTY500.map(([sym, name]) => [normName(name), sym.toUpperCase()]));

/** "NSE:TCS", "tcs.ns", "TCS-EQ" -> "TCS". Hyphens inside a symbol (BAJAJ-AUTO) are kept. */
export function normalizeSymbol(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/^(NSE|BSE)[:\s]+/, '')
    .replace(/\.(NS|BO)$/, '')
    .replace(/-(EQ|BE|SM|ST|BZ|N1|N2)$/, '')
    .trim();
}

export type MatchKind = 'symbol' | 'name' | 'existing' | 'unlisted';
export interface Match {
  kind: MatchKind;
  symbol: string;
  name: string;
}

export function matchCompany(rawSymbol: string, rawName: string, existing: readonly Pick<Company, 'symbol' | 'name'>[]): Match | null {
  const sym = normalizeSymbol(rawSymbol);
  const mine = new Map(existing.map((c) => [c.symbol.toUpperCase(), c.name]));
  if (sym && BY_SYMBOL.has(sym)) return { kind: 'symbol', symbol: sym, name: BY_SYMBOL.get(sym) as string };
  if (sym && mine.has(sym)) return { kind: 'existing', symbol: sym, name: mine.get(sym) as string };
  // Some brokers (and some columns) hold the company name where a symbol is expected.
  for (const candidate of [rawName, rawSymbol]) {
    const n = normName(candidate);
    if (n.length < 3) continue;
    const exact = BY_NAME.get(n);
    if (exact) return { kind: 'name', symbol: exact, name: BY_SYMBOL.get(exact) as string };
    const mineExact = existing.find((c) => normName(c.name) === n);
    if (mineExact) return { kind: 'existing', symbol: mineExact.symbol.toUpperCase(), name: mineExact.name };
    if (n.length >= 6) {
      const hits = [...BY_NAME.entries()].filter(([k]) => k.startsWith(n) || n.startsWith(k));
      if (hits.length === 1) return { kind: 'name', symbol: (hits[0] as [string, string])[1], name: BY_SYMBOL.get((hits[0] as [string, string])[1]) as string };
    }
  }
  // Not in the NIFTY 500 (an ETF, a small company): kept as its own company if the symbol is usable.
  if (/^[A-Z0-9&.\-]{1,20}$/.test(sym)) return { kind: 'unlisted', symbol: sym, name: rawName.trim() || sym };
  return null;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export interface ImportRow {
  /** 1-based line in the file (the header is line 1 unless the file has none). */
  line: number;
  match: Match | null;
  date: string;
  quantity: number;
  price: number;
  side: 'BUY' | 'SELL';
  /** Why the row cannot be imported; empty when it can. */
  errors: string[];
  /** Things worth a look that do not block it. */
  warnings: string[];
}

export function buildRows(table: ParsedTable, mapping: Mapping, existing: readonly Pick<Company, 'symbol' | 'name'>[], now = Date.now()): ImportRow[] {
  const cell = (r: string[], f: Field) => (mapping[f] === undefined ? '' : (r[mapping[f] as number] ?? '').trim());
  return table.rows.map((r, idx) => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const line = idx + (table.headerless ? 1 : 2);
    const match = matchCompany(cell(r, 'symbol'), cell(r, 'name'), existing);
    if (!match) {
      errors.push(
        mapping.symbol === undefined
          ? 'Not found in the NIFTY 500 by name, and the file has no symbol column. Add the company from Discover first, then import again.'
          : 'Company not recognised.'
      );
    }
    else if (match.kind === 'name') warnings.push(`Matched by name to ${match.symbol}.`);
    else if (match.kind === 'unlisted') warnings.push('Not in the NIFTY 500: added as its own company, with no price or news matching.');
    const quantity = parseAmount(cell(r, 'quantity'));
    if (!(quantity > 0)) errors.push('Quantity is missing or not a positive number.');
    const price = parseAmount(cell(r, 'price'));
    if (!(price > 0)) errors.push('Price is missing or not a positive number.');
    let date = '';
    const rawDate = cell(r, 'date');
    if (rawDate) {
      const d = parseDate(rawDate);
      if (!d) warnings.push(`Date "${rawDate}" not understood: imported without a date.`);
      else if (Date.parse(d) > now + 24 * 3600 * 1000) errors.push('Date is in the future.');
      else date = d;
    }
    let side: 'BUY' | 'SELL' = 'BUY';
    const rawSide = cell(r, 'side');
    if (rawSide) {
      if (/^(s|sell|sold|sale)\b/i.test(rawSide)) side = 'SELL';
      else if (!/^(b|buy|bought|purchase)\b/i.test(rawSide)) errors.push(`"${rawSide}" is not buy or sell.`);
    }
    return { line, match, date, quantity: Number.isFinite(quantity) ? quantity : 0, price: Number.isFinite(price) ? price : 0, side, errors, warnings };
  });
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

export type ImportMode = 'add' | 'replace';

export interface PlannedCompany {
  symbol: string;
  name: string;
  /** Id of the company already in the app, when there is one. */
  existingId?: string;
  /** Drop the records already held for this company first. */
  replace: boolean;
  txs: Array<{ date: string; quantity: number; price: number; side?: 'SELL' }>;
}

export interface ImportPlan {
  companies: PlannedCompany[];
  /** Rows left out, with the reason. */
  skipped: Array<{ line: number; symbol: string; reason: string }>;
  duplicates: number;
  newCompanies: number;
  /** Records in the plan. */
  added: number;
  /** Existing records that a replace would remove. */
  replaced: number;
}

const samePrice = (a: number, b: number) => Math.abs(a - b) < 0.005;

/**
 * Turns the chosen rows into changes. A record already held (same date, quantity, price and side) is not added
 * twice; a sale that sells more than is held at that point is left out; "replace" starts those companies afresh.
 */
export function planImport(rows: readonly ImportRow[], existing: readonly Company[], mode: ImportMode): ImportPlan {
  const plan: ImportPlan = { companies: [], skipped: [], duplicates: 0, newCompanies: 0, added: 0, replaced: 0 };
  const groups = new Map<string, ImportRow[]>();
  for (const r of rows) {
    if (!r.match || r.errors.length) continue;
    const k = r.match.symbol;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [symbol, list] of groups) {
    const have = existing.find((c) => c.symbol.toUpperCase() === symbol);
    const replace = mode === 'replace' && !!have && have.transactions.length > 0;
    let held = replace ? [] : [...(have?.transactions ?? [])];
    if (replace) plan.replaced += have?.transactions.length ?? 0;
    const entry: PlannedCompany = { symbol, name: have?.name ?? (list[0] as ImportRow).match!.name, ...(have ? { existingId: have.id } : {}), replace, txs: [] };
    // Purchases first (oldest first), then sales, so a sale is checked against everything bought before it.
    const ordered = [...list].sort((a, b) => Number(a.side === 'SELL') - Number(b.side === 'SELL') || (a.date || '0000').localeCompare(b.date || '0000') || a.line - b.line);
    for (const r of ordered) {
      const dup = held.some((t) => t.date === r.date && (t.side ?? 'BUY') === r.side && t.quantity === r.quantity && samePrice(t.price, r.price));
      if (dup) {
        plan.duplicates++;
        continue;
      }
      if (r.side === 'SELL') {
        const problem = checkSale(held, { date: r.date, quantity: r.quantity, price: r.price });
        if (problem) {
          plan.skipped.push({ line: r.line, symbol, reason: 'Sale is larger than the shares recorded before it.' });
          continue;
        }
      }
      const tx = { date: r.date, quantity: r.quantity, price: r.price, ...(r.side === 'SELL' ? { side: 'SELL' as const } : {}) };
      entry.txs.push(tx);
      held = [...held, { id: `plan-${held.length}`, ...tx }];
    }
    if (entry.txs.length || replace) {
      plan.companies.push(entry);
      plan.added += entry.txs.length;
      if (!have) plan.newCompanies++;
    }
  }
  return plan;
}
