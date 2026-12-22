import type { Company, RawNewsItem, SourceStatus } from '../types';
import type { SourceDef } from './sources';
import { feedToRaw } from './parsers/rss';
import { aliasesFor } from '../services/relevance';
import { publisherSites } from './publishers';

/**
 * Source adapters are independent: each takes its definition + context and
 * returns items or throws. The collector isolates failures, so one broken
 * adapter can never break the others or the app.
 */
export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface AdapterContext {
  fetchFn: FetchFn;
  companies: Company[];
  corsProxy: string;
  /** Base URL for same-origin files (the Vite BASE_URL). */
  baseUrl: string;
  timeoutMs: number;
}

export interface AdapterResult {
  items: RawNewsItem[];
  message?: string;
  generatedAt?: string | null;
  /** Per-company "last searched" times (shard adapter). */
  companyAsOf?: Record<string, string>;
}

export type Adapter = (def: SourceDef, ctx: AdapterContext) => Promise<AdapterResult>;

export function proxied(url: string, proxy: string): string {
  const p = proxy.trim();
  if (!p) return url;
  return p.includes('{url}') ? p.replace('{url}', encodeURIComponent(url)) : p + encodeURIComponent(url);
}

export async function fetchTextWithTimeout(fetchFn: FetchFn, url: string, timeoutMs: number): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** Human-readable explanation of a failed fetch. */
export function explainError(e: unknown, direct: boolean): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/abort/i.test(msg)) return 'Timed out.';
  if (/HTTP \d+/.test(msg)) return `Server answered ${msg}.`;
  if (direct && /failed to fetch|networkerror|load failed|fetch/i.test(msg)) {
    return 'Blocked by the browser (most likely no CORS permission from the publisher) or you are offline.';
  }
  return msg;
}

// --- Snapshot adapter ------------------------------------------------------

interface SnapshotFile {
  generatedAt: string | null;
  sources?: Array<{ id: string; ok: boolean; count: number; error?: string }>;
  items: RawNewsItem[];
}

export const snapshotAdapter: Adapter = async (def, ctx) => {
  const url = ctx.baseUrl.replace(/\/?$/, '/') + (def.url ?? '') + `?t=${Math.floor(Date.now() / 60000)}`;
  const text = await fetchTextWithTimeout(ctx.fetchFn, url, ctx.timeoutMs);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Snapshot file is not valid JSON.');
  }
  const snap = parsed as Partial<SnapshotFile>;
  if (!snap || !Array.isArray(snap.items)) throw new Error('Snapshot file has an unexpected format.');
  const failed = (snap.sources ?? []).filter((s) => !s.ok);
  const generatedAt = typeof snap.generatedAt === 'string' ? snap.generatedAt : null;
  let message: string | undefined;
  if (!generatedAt) message = 'No snapshot has been generated yet. Run `npm run fetch-news` or the GitHub Actions workflow.';
  else if (failed.length) message = `${failed.length} upstream feed(s) failed when the snapshot was built: ${failed.map((f) => f.id).join(', ')}.`;
  return { items: snap.items, generatedAt, message };
};

// --- Per-company shard adapter ---------------------------------------------

export const SHARD_DIR = 'data/news/';
const SHARD_CONCURRENCY = 6;
/** Never fetch more than this many shards in one refresh (a followed list is small; this is a safety cap). */
const MAX_SHARDS = 60;

interface ShardIndexFile {
  companies?: Record<string, { file: string; fetchedAt: string; count?: number }>;
}

/**
 * Reads data/news/index.json, then only the small shard files for the companies
 * the user follows. Same-origin static files: no CORS, no third-party calls.
 */
export const shardsAdapter: Adapter = async (_def, ctx) => {
  const base = ctx.baseUrl.replace(/\/?$/, '/') + SHARD_DIR;
  const idxText = await fetchTextWithTimeout(ctx.fetchFn, `${base}index.json?t=${Math.floor(Date.now() / 60000)}`, ctx.timeoutMs);
  let idx: ShardIndexFile;
  try {
    idx = JSON.parse(idxText) as ShardIndexFile;
  } catch {
    throw new Error('Company news index is not valid JSON.');
  }
  const entries = idx?.companies && typeof idx.companies === 'object' ? idx.companies : null;
  if (!entries) throw new Error('Company news index has an unexpected format.');

  const wanted = [...new Set(ctx.companies.map((c) => c.symbol.toUpperCase()))];
  const covered = wanted.filter((s) => entries[s]).slice(0, MAX_SHARDS);
  const items: RawNewsItem[] = [];
  const companyAsOf: Record<string, string> = {};
  const errors: string[] = [];

  let next = 0;
  const worker = async () => {
    while (next < covered.length) {
      const sym = covered[next++] as string;
      const e = entries[sym] as { file: string; fetchedAt: string };
      try {
        const text = await fetchTextWithTimeout(ctx.fetchFn, `${base}${encodeURIComponent(e.file)}?v=${encodeURIComponent(e.fetchedAt)}`, ctx.timeoutMs);
        const shard = JSON.parse(text) as { items?: RawNewsItem[] };
        if (Array.isArray(shard.items)) items.push(...shard.items);
        companyAsOf[sym] = e.fetchedAt;
      } catch {
        errors.push(sym);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(SHARD_CONCURRENCY, covered.length) }, worker));

  const missing = wanted.filter((s) => !entries[s]);
  const parts: string[] = [];
  if (!Object.keys(entries).length) parts.push('No company news has been collected yet; the first scheduled run fills it in gradually.');
  else parts.push(`${covered.length - errors.length} of ${wanted.length} followed companies have their own news file.`);
  if (missing.length && wanted.length) parts.push(`Not collected yet or not covered: ${missing.slice(0, 6).join(', ')}${missing.length > 6 ? '…' : ''}.`);
  if (errors.length) parts.push(`Could not read: ${errors.join(', ')}.`);
  return { items, companyAsOf, message: parts.join(' ') };
};

// --- Direct RSS adapter ----------------------------------------------------

export const rssAdapter: Adapter = async (def, ctx) => {
  if (!def.url) throw new Error('No feed URL.');
  const xml = await fetchTextWithTimeout(ctx.fetchFn, proxied(def.url, ctx.corsProxy), ctx.timeoutMs).catch((e) => {
    throw new Error(explainError(e, true));
  });
  const { items, skippedNoDate } = feedToRaw(xml, { sourceId: def.id, sourceName: def.name, sourceType: def.type });
  return { items, message: skippedNoDate ? `${skippedNoDate} item(s) skipped (no valid date).` : undefined };
};

// --- Direct Google News adapter -------------------------------------------

export function googleNewsUrl(company: Pick<Company, 'name' | 'aliases'>, base = 'https://news.google.com/rss/search'): string {
  const phrase = aliasesFor(company)[0] ?? company.name;
  const q = `"${phrase}" when:2d`;
  return `${base}?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
}

/** Market-wide searches for the last hour, run by the quick job. One request each. */
export const FRESH_QUERIES = [
  '(Nifty OR Sensex OR "stock market" OR shares) when:1h',
  '("stocks to watch" OR "share price" OR "quarterly results" OR IPO OR dividend) when:1h',
] as const;

export function freshNewsUrl(query: string, base = 'https://news.google.com/rss/search'): string {
  return `${base}?q=${encodeURIComponent(query)}&hl=en-IN&gl=IN&ceid=IN:en`;
}

/**
 * Bing News RSS, restricted to the chosen publishers' sites. Unlike Google, Bing
 * honours `site:`, so every result is already from a publisher the reader wants.
 * Sorted newest first; about a dozen stories per query.
 */
export function bingNewsUrl(company: Pick<Company, 'name' | 'aliases'>, sites: string[] = publisherSites(), base = 'https://www.bing.com/news/search'): string {
  const phrase = aliasesFor(company)[0] ?? company.name;
  const q = `"${phrase}" (${sites.map((s) => `site:${s}`).join(' OR ')})`;
  return `${base}?q=${encodeURIComponent(q)}&format=rss&setmkt=en-IN&qft=${encodeURIComponent('sortbydate="1"')}`;
}

export const googleNewsAdapter: Adapter = async (def, ctx) => {
  const items: RawNewsItem[] = [];
  const errors: string[] = [];
  for (const c of ctx.companies) {
    try {
      const xml = await fetchTextWithTimeout(ctx.fetchFn, proxied(googleNewsUrl(c, def.url), ctx.corsProxy), ctx.timeoutMs);
      items.push(
        ...feedToRaw(xml, { sourceId: def.id, sourceName: def.name, sourceType: def.type, hintSymbols: [c.symbol] }, { googleNews: true }).items
      );
    } catch (e) {
      errors.push(`${c.symbol}: ${explainError(e, true)}`);
    }
  }
  if (!items.length && errors.length) throw new Error(errors[0]);
  return { items, message: errors.length ? errors.join(' ') : undefined };
};

export const ADAPTERS: Record<string, Adapter | undefined> = {
  snapshot: snapshotAdapter,
  shards: shardsAdapter,
  rss: rssAdapter,
  'google-news': googleNewsAdapter,
};

export function failedStatus(def: SourceDef, message: string, now: string): SourceStatus {
  return { sourceId: def.id, sourceName: def.name, state: 'failed', itemCount: 0, message, checkedAt: now };
}
