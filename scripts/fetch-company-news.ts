/**
 * Per-company news, built into small static shards so the hosted app can show
 * news for ANY NIFTY 500 company (plus defaults and config/extra-companies.json):
 *
 *   public/data/news/index.json    which companies have a shard, and when each was searched
 *   public/data/news/<SYMBOL>.json the newest few stories for that company
 *
 * Google News RSS is unofficial and shared GitHub runner IPs are easy to
 * throttle, so this is deliberately gentle (see src/news/schedule.ts):
 *  - a small budget per run (12 searches), stalest companies first, so
 *    all 500 rotate through in about five days (followed and default companies sooner),
 *  - two independent providers (Google News and Bing News), each with its own budget (an engine that is
 *    paused hands its unused searches to the other, up to a ceiling),
 *    cool-down and back-off, so a block from one never stops the other,
 *  - one request at a time, a random 10 - 20 s pause between them,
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
import { bingNewsUrl, googleNewsUrl } from '../src/news/adapters';
import { mergeItems } from '../src/news/merge';
import { matchCompanies } from '../src/services/relevance';
import { feedToRaw } from '../src/news/parsers/rss';
import { cooldownHours, EMPTY_INDEX, failoverExtra, isThrottleSignal, jitter, LIMITS, planRun, runGate, shardFile } from '../src/news/schedule';
import type { ProviderState, ShardIndex } from '../src/news/schedule';
import { publisherIdOf } from '../src/news/publishers';
import type { Company, RawNewsItem } from '../src/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const NEWS_DIR = resolve(ROOT, 'public/data/news');
const EXTRA = resolve(ROOT, 'config/extra-companies.json');
const PRIORITY = resolve(ROOT, 'config/priority-companies.json');
const UA = 'StockBriefBot/1.0 (personal, non-commercial headline reader; gentle: a few searches per run; respects robots/terms)';
const SOURCE_ID = 'company-news';
const SOURCE_NAME = 'Google News (company search)';
const KEEP_DAYS = 2;
const SEARCH_BASE = 'https://news.google.com/rss/search';

/**
 * Keep only the publishers readers can choose (src/news/publishers.ts): the same
 * story shows up on dozens of outlets, and storing them all is just noise and size.
 * Input is newest-first; output is capped and newest-first.
 */
export function keepChosenPublishers<T extends { sourceName: string }>(newestFirst: T[], max: number): T[] {
  return newestFirst.filter((i) => publisherIdOf(i.sourceName) !== null).slice(0, max);
}

interface Provider {
  id: 'google' | 'bing';
  label: string;
  url(c: Company): string;
  parse(body: string, company: Company): RawNewsItem[];
}

const PROVIDERS: Provider[] = [
  {
    id: 'google',
    label: 'Google News',
    url: (c) => googleNewsUrl(c, SEARCH_BASE),
    parse: (body, c) => feedToRaw(body, { sourceId: SOURCE_ID, sourceName: SOURCE_NAME, sourceType: 'journalism', hintSymbols: [c.symbol.toUpperCase()] }, { googleNews: true }).items,
  },
  {
    // A second, independent search engine with its own rate limits. It honours site: so only the chosen publishers come back.
    id: 'bing',
    label: 'Bing News',
    url: (c) => bingNewsUrl(c),
    // Bing's matching is loose (it returned an unrelated pay-commission story for a pathology lab), so unlike an exact-phrase
    // Google search, a story is kept only if it actually names the company.
    parse: (body, c) =>
      feedToRaw(body, { sourceId: SOURCE_ID, sourceName: 'Bing News (company search)', sourceType: 'journalism' }, { bing: true }).items.filter(
        (i) => matchCompanies(i, [{ ...c, industryKeywords: [] }]).relevance === 'direct'
      ).map((i) => ({ ...i, hintSymbols: [c.symbol.toUpperCase()] })),
  },
];

/** Google's gate lives at the top level of the index (older cached indexes); other providers under `providers`. */
function stateOf(index: ShardIndex, id: Provider['id']): ProviderState {
  if (id === 'google') return index;
  index.providers = index.providers ?? {};
  return (index.providers.bing = index.providers.bing ?? { lastRunAt: null, cooldownUntil: null, strikes: 0 });
}

export type FetchText = (url: string) => Promise<{ status: number; body: string }>;

const realFetch: FetchText = async (url) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' } });
  return { status: res.status, body: await res.text() };
};

export interface CompanyNewsOptions {
  /** Companies being followed right now (dev server). They are searched first. */
  followed?: Company[];
  /** Search ONLY the followed companies, never the NIFTY 500 rotation (the dev server uses this). */
  onlyFollowed?: boolean;
  /** A person asked for this run: skips the "previous run was recent" gate (never the cool-down). */
  manual?: boolean;
  /** Searches per provider per run. */
  budget?: number;
  /** Which providers to use (default both). */
  providers?: Array<'google' | 'bing'>;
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

  const universe = await loadUniverse();
  for (const c of opts.followed ?? []) universe.set(c.symbol.toUpperCase(), { ...c, status: 'WATCHLIST' });
  if (opts.onlyFollowed) {
    const keep = new Set((opts.followed ?? []).map((c) => c.symbol.toUpperCase()));
    for (const sym of [...universe.keys()]) if (!keep.has(sym)) universe.delete(sym);
  }
  const configuredPriority = (await readJson<string[]>(PRIORITY)) ?? [];
  const priority = [...(opts.followed ?? []).map((c) => c.symbol), ...configuredPriority];
  const cutoffMs = KEEP_DAYS * 24 * 3600 * 1000;

  const providers = PROVIDERS.filter((p) => (opts.providers ?? ['google', 'bing']).includes(p.id));
  const total = { requested: 0, written: 0, throttled: false };
  const skipped: string[] = [];

  // Each provider is gated, budgeted and throttled on its own: a block from one never stops the other.
  // The second provider sees what the first just wrote, so the two search different companies.
  //
  // Failover: searches an engine cannot use (it is cooling down, or it stopped early on a throttling signal)
  // go into a pool that the other engine may spend on top of its own budget, up to LIMITS.maxBudget.
  // An explicit budget (tests, the dev server) turns this off so the numbers stay exactly as asked for.
  const ownBudget = (p: Provider) => opts.budget ?? (p.id === 'bing' ? LIMITS.bingBudget : LIMITS.budget);
  const failover = opts.budget === undefined;
  let pool = 0;
  if (failover) {
    for (const p of providers) {
      if (/cooling down/.test(runGate(stateOf(index, p.id), now(), manual).reason ?? '')) pool += ownBudget(p);
    }
  }
  for (const provider of providers) {
    const state = stateOf(index, provider.id);
    const gate = runGate(state, now(), manual);
    if (!gate.run) {
      log(`${provider.label}: skipped: ${gate.reason}`);
      skipped.push(`${provider.label}: ${gate.reason}`);
      continue;
    }
    const own = ownBudget(provider);
    const extra = failover ? failoverExtra(own, pool, LIMITS.maxBudget[provider.id]) : 0;
    pool -= extra;
    const plan = planRun({ universe: [...universe.keys()], priority, index, now: now(), budget: own + extra });
    if (!plan.length) {
      log(`${provider.label}: nothing is due: every company was searched recently`);
      skipped.push(`${provider.label}: nothing due`);
      continue;
    }
    if (extra) log(`${provider.label}: taking over ${extra} searches from the paused engine (own budget ${own})`);
    log(`${provider.label}: ${plan.length} searches planned; about ${Math.round((plan.length * (LIMITS.delayMinMs + LIMITS.delayMaxMs)) / 2 / 1000)} s`);

    let requested = 0;
    let written = 0;
    let throttled = false;
    let failures = 0;
    for (const [i, symbol] of plan.entries()) {
      const company = universe.get(symbol) as Company;
      requested++;
      try {
        const { status, body } = await fetchText(provider.url(company));
        if (isThrottleSignal(status, body)) {
          throttled = true;
          log(`${provider.label}: throttling signal (HTTP ${status}) after ${requested} searches: stopping immediately`);
          break;
        }
        if (status < 200 || status >= 300) throw new Error(`HTTP ${status}`);

        const fresh = keepChosenPublishers(
          provider.parse(body, company).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
          Number.MAX_SAFE_INTEGER
        );
        const file = shardFile(symbol);
        // Accumulate: a shard keeps what earlier searches (by either provider) found, until it is 48 h old.
        const earlier = (await readJson<{ items?: RawNewsItem[] }>(join(dir, file)))?.items ?? [];
        // Headlines only: the headline, link, publisher and time are stored, not the summary text.
        const items = mergeItems(earlier, fresh, now(), cutoffMs, LIMITS.maxItemsPerShard).map((i) => ({ ...i, summary: '' }));
        const fetchedAt = new Date(now()).toISOString();
        await writeJsonAtomic(join(dir, file), { symbol, fetchedAt, items });
        index.companies[symbol] = { file, fetchedAt, count: items.length };
        written++;
        failures = 0;
      } catch (e) {
        failures++;
        log(`${provider.label} ${symbol}: ${(e as Error).message}`);
        if (failures >= LIMITS.maxConsecutiveFailures) {
          log(`${provider.label}: ${failures} failures in a row: stopping`);
          break;
        }
      }
      if (written > 0 && written % 10 === 0) await writeJsonAtomic(indexPath, { ...index, generatedAt: new Date(now()).toISOString() }); // survive a killed job
      if (i < plan.length - 1) await sleep(jitter(LIMITS.delayMinMs, LIMITS.delayMaxMs, opts.rand));
    }

    state.lastRunAt = new Date(now()).toISOString();
    if (throttled && failover) pool += Math.max(0, own + extra - requested); // what this engine did not use, for the next one
    if (throttled) {
      state.strikes = (state.strikes ?? 0) + 1;
      state.cooldownUntil = new Date(now() + cooldownHours(state.strikes) * 3600 * 1000).toISOString();
      log(`${provider.label}: quiet until ${state.cooldownUntil} (strike ${state.strikes})`);
    } else if (written > 0) {
      state.strikes = 0;
      state.cooldownUntil = null;
    }
    total.requested += requested;
    total.written += written;
    total.throttled ||= throttled;
    await writeJsonAtomic(indexPath, { ...index, generatedAt: new Date(now()).toISOString() });
  }

  if (!total.requested && skipped.length === providers.length) {
    return { ok: true, skipped: skipped.join('; '), requested: 0, written: 0, throttled: false, remaining: 0 };
  }
  index.generatedAt = new Date(now()).toISOString();
  await writeJsonAtomic(indexPath, index);
  const remaining = [...universe.keys()].filter((s) => !index.companies[s]).length;
  log(`wrote ${total.written} shards in ${total.requested} searches; ${Object.keys(index.companies).length} companies covered, ${remaining} not yet searched`);
  return { ok: !total.throttled || total.written > 0, ...total, remaining };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const fromEnv = Number(process.env.COMPANY_NEWS_BUDGET);
  const budget = Number.isFinite(fromEnv) && fromEnv >= 1 ? Math.min(Math.floor(fromEnv), 600) : undefined;
  const only = (process.env.COMPANY_NEWS_PROVIDERS ?? '').split(',').filter((x): x is 'google' | 'bing' => x === 'google' || x === 'bing');
  buildCompanyNews({ budget, providers: only.length ? only : undefined, manual: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch' || process.argv.includes('--force') }).catch((e) => {
    console.error(e);
    process.exitCode = 0; // optional data: never fail the workflow
  });
}
