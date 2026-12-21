/**
 * Per-company news, built into small static shards so the hosted app can show
 * news for ANY NIFTY 500 company (plus defaults and config/extra-companies.json):
 *
 *   public/data/news/index.json    which companies have a shard, and when each was searched
 *   public/data/news/<SYMBOL>.json the newest few stories for that company
 *
 * Google News RSS is unofficial and shared GitHub runner IPs are easy to
 * throttle, so this is deliberately gentle (see src/news/schedule.ts):
 *  - a small budget per run (default 60 searches), stalest companies first, so
 *    all 500 are covered by rotation in about a day,
 *  - one request at a time, a random 2.5 - 4.5 s pause between them,
 *  - stops at the FIRST throttling signal (HTTP 429/403/503 or a block page) and
 *    stays quiet for 6 h, doubling up to 48 h if it keeps happening,
 *  - back-to-back automatic runs make no requests; nothing is re-searched within 6 h.
 * Shards already collected are never deleted, so a blocked run loses nothing.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NIFTY500 } from '../src/data/nifty500';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import { companyFromListing } from '../src/services/store';
import { googleNewsUrl } from '../src/news/adapters';
import { feedToRaw } from '../src/news/parsers/rss';
import { cooldownHours, EMPTY_INDEX, isThrottleSignal, jitter, LIMITS, planRun, runGate, shardFile } from '../src/news/schedule';
import type { ShardIndex } from '../src/news/schedule';
import { publisherIdOf } from '../src/news/publishers';
import { canonicalUrl } from '../src/utils/id';
import type { Company, RawNewsItem } from '../src/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const NEWS_DIR = resolve(ROOT, 'public/data/news');
const EXTRA = resolve(ROOT, 'config/extra-companies.json');
const PRIORITY = resolve(ROOT, 'config/priority-companies.json');
const UA = 'StockBriefBot/1.0 (personal, non-commercial headline reader; gentle: a few searches per run; respects robots/terms)';
const SOURCE_ID = 'company-news';
const SOURCE_NAME = 'Google News (company search)';
const KEEP_DAYS = 7;
const SEARCH_BASE = 'https://news.google.com/rss/search';

/**
 * Cap a newest-first list at `max`, but let stories from the publishers readers
 * can choose (src/news/publishers.ts) claim the slots first. Otherwise a busy
 * week of syndicated copy from other outlets would push them out of the file.
 * Result is newest-first again.
 */
export function keepPreferredFirst<T extends { sourceName: string; publishedAt: string }>(newestFirst: T[], max: number): T[] {
  const preferred = newestFirst.filter((i) => publisherIdOf(i.sourceName));
  const others = newestFirst.filter((i) => !publisherIdOf(i.sourceName));
  return [...preferred.slice(0, max), ...others.slice(0, Math.max(0, max - preferred.length))].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
}

export type FetchText = (url: string) => Promise<{ status: number; body: string }>;

const realFetch: FetchText = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' } });
  return { status: res.status, body: await res.text() };
};

export interface CompanyNewsOptions {
  /** Companies being followed right now (dev server). They are searched first. */
  followed?: Company[];
  /** A person asked for this run: skips the "previous run was recent" gate (never the cool-down). */
  manual?: boolean;
  budget?: number;
  outDir?: string;
  now?: () => number;
  fetchText?: FetchText;
  sleep?: (ms: number) => Promise<void>;
  rand?: () => number;
  log?: boolean;
}

export interface CompanyNewsResult {
  ok: boolean;
  skipped?: string;
  requested: number;
  written: number;
  throttled: boolean;
  remaining: number;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(value) + '\n');
  await rename(tmp, path);
}

/** Everything that can be searched, keyed by symbol. */
async function loadUniverse(): Promise<Map<string, Company>> {
  const map = new Map<string, Company>();
  for (const [sym, name] of NIFTY500) map.set(sym.toUpperCase(), { ...companyFromListing(sym, name, 'WATCHLIST'), id: sym.toLowerCase() });
  for (const c of createDefaultCompanies()) map.set(c.symbol.toUpperCase(), c);
  const extra = await readJson<Array<{ name?: string; symbol?: string; aliases?: string[] }>>(EXTRA);
  for (const e of extra ?? []) {
    if (!e.name || !e.symbol) continue;
    map.set(e.symbol.toUpperCase(), { ...companyFromListing(e.symbol, e.name, 'WATCHLIST'), id: e.symbol.toLowerCase(), aliases: [e.name, ...(e.aliases ?? [])] });
  }
  return map;
}

export async function buildCompanyNews(opts: CompanyNewsOptions = {}): Promise<CompanyNewsResult> {
  const log = opts.log === false ? () => {} : (...a: unknown[]) => console.log('[company-news]', ...a);
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const fetchText = opts.fetchText ?? realFetch;
  const dir = opts.outDir ?? NEWS_DIR;
  const indexPath = join(dir, 'index.json');

  const index: ShardIndex = { ...EMPTY_INDEX, companies: {}, ...((await readJson<ShardIndex>(indexPath)) ?? {}) };
  index.companies = index.companies ?? {};
  const manual = opts.manual === true || process.env.FORCE_COMPANY_NEWS === '1';

  const gate = runGate(index, now(), manual);
  if (!gate.run) {
    log(`skipped: ${gate.reason}`);
    return { ok: true, skipped: gate.reason, requested: 0, written: 0, throttled: false, remaining: 0 };
  }

  const universe = await loadUniverse();
  for (const c of opts.followed ?? []) universe.set(c.symbol.toUpperCase(), { ...c, status: 'WATCHLIST' });
  const configuredPriority = (await readJson<string[]>(PRIORITY)) ?? [];
  const priority = [...(opts.followed ?? []).map((c) => c.symbol), ...createDefaultCompanies().map((c) => c.symbol), ...configuredPriority];

  const plan = planRun({ universe: [...universe.keys()], priority, index, now: now(), budget: opts.budget });
  if (!plan.length) {
    log('nothing is due: every company was searched recently');
    return { ok: true, skipped: 'nothing due', requested: 0, written: 0, throttled: false, remaining: 0 };
  }
  log(`${plan.length} searches planned (budget ${opts.budget ?? LIMITS.budget}); ~${Math.round(((plan.length * (LIMITS.delayMinMs + LIMITS.delayMaxMs)) / 2) / 1000)} s`);

  let requested = 0;
  let written = 0;
  let throttled = false;
  let failures = 0;
  const cutoff = now() - KEEP_DAYS * 24 * 3600 * 1000;

  for (const [i, symbol] of plan.entries()) {
    const company = universe.get(symbol) as Company;
    requested++;
    try {
      const { status, body } = await fetchText(googleNewsUrl(company, SEARCH_BASE));
      if (isThrottleSignal(status, body)) {
        throttled = true;
        log(`throttling signal (HTTP ${status}) after ${requested} searches: stopping immediately`);
        break;
      }
      if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);

      const seen = new Set<string>();
      let items: RawNewsItem[] = feedToRaw(body, { sourceId: SOURCE_ID, sourceName: SOURCE_NAME, sourceType: 'journalism', hintSymbols: [symbol] }, { googleNews: true })
        .items.filter((it) => Date.parse(it.publishedAt) >= cutoff)
        .filter((it) => {
          const k = canonicalUrl(it.url);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        })
        .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
      items = keepPreferredFirst(items, LIMITS.maxItemsPerShard);

      const file = shardFile(symbol);
      const fetchedAt = new Date(now()).toISOString();
      await writeJsonAtomic(join(dir, file), { symbol, fetchedAt, items });
      index.companies[symbol] = { file, fetchedAt, count: items.length };
      written++;
      failures = 0;
    } catch (e) {
      failures++;
      log(`${symbol}: ${(e as Error).message}`);
      if (failures >= LIMITS.maxConsecutiveFailures) {
        log(`${failures} failures in a row: stopping this run`);
        break;
      }
    }
    if (written > 0 && written % 10 === 0) await writeJsonAtomic(indexPath, { ...index, generatedAt: new Date(now()).toISOString() }); // survive a killed job
    if (i < plan.length - 1) await sleep(jitter(LIMITS.delayMinMs, LIMITS.delayMaxMs, opts.rand));
  }

  const stamp = new Date(now()).toISOString();
  index.generatedAt = stamp;
  index.lastRunAt = stamp;
  if (throttled) {
    index.strikes = (index.strikes ?? 0) + 1;
    index.cooldownUntil = new Date(now() + cooldownHours(index.strikes) * 3600 * 1000).toISOString();
    log(`quiet until ${index.cooldownUntil} (strike ${index.strikes})`);
  } else if (written > 0) {
    index.strikes = 0;
    index.cooldownUntil = null;
  }
  await writeJsonAtomic(indexPath, index);

  const remaining = [...universe.keys()].filter((s) => !index.companies[s]).length;
  log(`wrote ${written} shards in ${requested} searches; ${Object.keys(index.companies).length} companies covered, ${remaining} not yet searched`);
  return { ok: !throttled || written > 0, requested, written, throttled, remaining };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const fromEnv = Number(process.env.COMPANY_NEWS_BUDGET);
  const budget = Number.isFinite(fromEnv) && fromEnv >= 1 ? Math.min(Math.floor(fromEnv), 600) : undefined;
  buildCompanyNews({ budget, manual: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || process.argv.includes('--force') }).catch((e) => {
    console.error(e);
    process.exitCode = 0; // optional data: never fail the workflow
  });
}
