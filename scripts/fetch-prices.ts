/**
 * Builds public/data/prices.json: the latest price and previous close for every
 * NIFTY 500 company (plus the default/extra companies). Runs in Node, never in
 * the browser: Yahoo sends no CORS headers, and the app only ever reads the
 * resulting static file. Prices are delayed / end-of-day, for context only.
 *
 * Yahoo is called SPARSELY:
 *  - batched: one request carries ~20 symbols (the whole list is ~25 requests),
 *  - skipped when the stored file is younger than 3 hours,
 *  - skipped when the market is closed and the stored file is already a
 *    post-close one (see src/services/marketHours.ts),
 *  - a pause between batches, and it stops on the first throttling answer.
 * `--force` (or FORCE_PRICES=1) overrides the skips.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NIFTY500 } from '../src/data/nifty500';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import { shouldRefetch } from '../src/services/marketHours';
import type { PricesFile, Quote } from '../src/services/prices';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PRICES_FILE = resolve(ROOT, 'public/data/prices.json');
const EXTRA = resolve(ROOT, 'config/extra-companies.json');
const UA = 'Mozilla/5.0 StockBrief (personal, non-commercial; batched, at most every few hours)';
const BATCH = 20;
const PAUSE_MS = 1000;

export type { PricesFile, Quote };

export const chunk = <T>(list: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Yahoo "spark" answer -> quotes keyed by NSE symbol (".NS" removed). Bad entries are skipped. */
export function parseSpark(json: unknown): { quotes: Record<string, Quote>; latest: number } {
  const quotes: Record<string, Quote> = {};
  let latest = 0;
  if (typeof json !== 'object' || json === null) return { quotes, latest };
  for (const [key, raw] of Object.entries(json as Record<string, unknown>)) {
    if (!key.endsWith('.NS') || typeof raw !== 'object' || raw === null) continue;
    const r = raw as { close?: Array<number | null>; chartPreviousClose?: number | null; previousClose?: number | null; timestamp?: number[] };
    const closes = Array.isArray(r.close) ? r.close.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0) : [];
    const price = closes[closes.length - 1];
    if (price === undefined) continue;
    const prev = [r.chartPreviousClose, r.previousClose].find((x): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0);
    quotes[key.slice(0, -3).toUpperCase()] = { price, prevClose: prev ?? null };
    const ts = Array.isArray(r.timestamp) ? r.timestamp[r.timestamp.length - 1] : undefined;
    if (typeof ts === 'number' && ts > latest) latest = ts;
  }
  return { quotes, latest };
}

async function symbolsToFetch(): Promise<string[]> {
  const set = new Set<string>(NIFTY500.map(([s]) => s.toUpperCase()));
  for (const c of createDefaultCompanies()) set.add(c.symbol.toUpperCase());
  try {
    const extra = JSON.parse(await readFile(EXTRA, 'utf8')) as Array<{ symbol?: string }>;
    for (const e of extra) if (e.symbol) set.add(e.symbol.toUpperCase());
  } catch {
    /* no extra file */
  }
  return [...set];
}

async function readPrevious(): Promise<PricesFile | null> {
  try {
    const j = JSON.parse(await readFile(PRICES_FILE, 'utf8')) as PricesFile;
    return j && typeof j.generatedAt === 'string' ? j : null;
  } catch {
    return null;
  }
}

export interface PricesResult {
  ok: boolean;
  skipped?: boolean;
  count: number;
  requests: number;
}

let inflight: Promise<PricesResult> | null = null;

/** Concurrent callers (dev start-up + a Refresh click) share one run instead of calling Yahoo twice. */
export function buildPrices(opts: { force?: boolean; log?: boolean } = {}): Promise<PricesResult> {
  inflight ??= run(opts).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run(opts: { force?: boolean; log?: boolean }): Promise<PricesResult> {
  const log = opts.log === false ? () => {} : (...a: unknown[]) => console.log('[prices]', ...a);
  const previous = await readPrevious();
  const force = opts.force === true || process.env.FORCE_PRICES === '1';
  if (!force && !shouldRefetch(previous?.generatedAt, Date.now())) {
    log(`skipped: stored prices from ${previous?.generatedAt} are recent enough (or already final for the last session)`);
    return { ok: true, skipped: true, count: Object.keys(previous?.quotes ?? {}).length, requests: 0 };
  }

  const symbols = await symbolsToFetch();
  const quotes: Record<string, Quote> = {};
  let latest = 0;
  let requests = 0;
  for (const group of chunk(symbols, BATCH)) {
    const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${group.map((s) => encodeURIComponent(`${s}.NS`)).join(',')}&range=1d&interval=1d`;
    requests++;
    try {
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status === 403) {
        log(`stopped after HTTP ${res.status} (throttled); keeping what was collected so far`);
        break;
      }
      if (!res.ok) {
        log(`batch failed: HTTP ${res.status}`);
      } else {
        const parsed = parseSpark(await res.json());
        Object.assign(quotes, parsed.quotes);
        latest = Math.max(latest, parsed.latest);
      }
    } catch (e) {
      log(`batch failed: ${(e as Error).message}`);
    }
    await new Promise((r) => setTimeout(r, PAUSE_MS));
  }

  const count = Object.keys(quotes).length;
  if (!count) {
    log('no prices received; leaving any previous file untouched');
    return { ok: false, count: 0, requests };
  }
  // A partial run (throttled) must not erase symbols a previous run had.
  const merged = { ...(previous?.quotes ?? {}), ...quotes };
  const file: PricesFile = {
    generatedAt: new Date().toISOString(),
    marketTime: latest ? new Date(latest * 1000).toISOString() : (previous?.marketTime ?? null),
    quotes: merged,
  };
  await mkdir(dirname(PRICES_FILE), { recursive: true });
  await writeFile(PRICES_FILE, JSON.stringify(file) + '\n');
  log(`wrote ${count} fresh quotes (${Object.keys(merged).length} total) in ${requests} requests`);
  return { ok: true, count, requests };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  buildPrices({ force: process.argv.includes('--force') }).catch((e) => {
    console.error(e);
    process.exitCode = 0; // prices are optional; never fail the workflow
  });
}
