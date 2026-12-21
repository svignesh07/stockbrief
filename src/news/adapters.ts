import type { Company, RawNewsItem, SourceStatus } from '../types';
import type { SourceDef } from './sources';
import { feedToRaw } from './parsers/rss';
import { aliasesFor } from '../services/relevance';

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
  const q = `"${phrase}" when:7d`;
  return `${base}?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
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
  rss: rssAdapter,
  'google-news': googleNewsAdapter,
};

export function failedStatus(def: SourceDef, message: string, now: string): SourceStatus {
  return { sourceId: def.id, sourceName: def.name, state: 'failed', itemCount: 0, message, checkedAt: now };
}
