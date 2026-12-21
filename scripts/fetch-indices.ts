/**
 * Builds public/data/indices.json: latest value and day change for common
 * Indian indices. Runs in Node (browsers cannot call the quote API directly).
 * Values are end-of-day / delayed, for context only - not for trading.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shouldRefetch } from '../src/services/marketHours';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const INDICES_FILE = resolve(ROOT, 'public/data/indices.json');

const INDICES: Array<{ symbol: string; name: string }> = [
  { symbol: '^NSEI', name: 'NIFTY 50' },
  { symbol: '^BSESN', name: 'SENSEX' },
  { symbol: '^NSEBANK', name: 'BANK NIFTY' },
  { symbol: '^CNXIT', name: 'NIFTY IT' },
  { symbol: '^INDIAVIX', name: 'INDIA VIX' },
];

export interface IndexQuote {
  name: string;
  value: number;
  change: number;
  changePct: number;
}

async function quote(symbol: string, name: string): Promise<IndexQuote> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
  const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 StockBrief' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const j = (await res.json()) as { chart: { result?: Array<{ meta: { regularMarketPrice: number; chartPreviousClose?: number; previousClose?: number } }> } };
  const m = j.chart.result?.[0]?.meta;
  if (!m) throw new Error('no data');
  const prev = m.chartPreviousClose ?? m.previousClose ?? m.regularMarketPrice;
  const change = m.regularMarketPrice - prev;
  return { name, value: m.regularMarketPrice, change, changePct: prev ? (change / prev) * 100 : 0 };
}

export async function buildIndices(opts: { force?: boolean } = {}): Promise<{ ok: boolean; count: number; skipped?: boolean }> {
  // Sparse by design: not more often than every few hours, and not again once a post-close file exists.
  if (!opts.force && process.env.FORCE_PRICES !== '1') {
    try {
      const prev = JSON.parse(await readFile(INDICES_FILE, 'utf8')) as { generatedAt?: string; items?: unknown[] };
      if (!shouldRefetch(prev.generatedAt, Date.now())) return { ok: true, count: prev.items?.length ?? 0, skipped: true };
    } catch {
      /* no previous file: fetch */
    }
  }
  const results = await Promise.allSettled(INDICES.map((i) => quote(i.symbol, i.name)));
  const items = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  if (!items.length) return { ok: false, count: 0 }; // keep any previous file
  await mkdir(dirname(INDICES_FILE), { recursive: true });
  await writeFile(INDICES_FILE, JSON.stringify({ generatedAt: new Date().toISOString(), items }, null, 1) + '\n');
  return { ok: true, count: items.length };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  buildIndices({ force: process.argv.includes('--force') }).then((r) => console.log('[indices]', r));
}
