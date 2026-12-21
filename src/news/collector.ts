import type { Company, NewsCache, Preferences, RawNewsItem, SourceStatus } from '../types';
import { ADAPTERS, failedStatus, explainError } from './adapters';
import type { FetchFn } from './adapters';
import { SOURCES, SNAPSHOT_SOURCE_ID } from './sources';
import type { SourceDef } from './sources';

export function isSourceEnabled(def: SourceDef, prefs: Pick<Preferences, 'sources'>): boolean {
  if (def.kind === 'unsupported') return false;
  return prefs.sources[def.id] ?? def.directByDefault;
}

export interface CollectOptions {
  fetchFn: FetchFn;
  companies: Company[];
  prefs: Pick<Preferences, 'sources' | 'corsProxy'>;
  baseUrl: string;
  timeoutMs?: number;
  now?: () => Date;
}

const MAX_CACHED_ITEMS = 800;
const MAX_AGE_MS = 45 * 24 * 3600 * 1000;

/**
 * Run every enabled adapter in parallel. Each is wrapped so a failure becomes
 * a SourceStatus, never an exception.
 */
export async function collectNews(
  previous: NewsCache | null,
  opts: CollectOptions
): Promise<{ cache: NewsCache; anySuccess: boolean }> {
  const now = (opts.now ?? (() => new Date()))();
  const nowIso = now.toISOString();
  const timeoutMs = opts.timeoutMs ?? 12000;

  const runs = SOURCES.map(async (def): Promise<{ status: SourceStatus; items: RawNewsItem[]; companyAsOf?: Record<string, string> }> => {
    if (def.kind === 'unsupported') {
      return {
        items: [],
        status: { sourceId: def.id, sourceName: def.name, state: 'unsupported', itemCount: 0, message: def.limitation, checkedAt: nowIso },
      };
    }
    if (!isSourceEnabled(def, opts.prefs)) {
      return { items: [], status: { sourceId: def.id, sourceName: def.name, state: 'skipped', itemCount: 0, message: 'Disabled in settings.', checkedAt: nowIso } };
    }
    const adapter = ADAPTERS[def.kind];
    if (!adapter) return { items: [], status: failedStatus(def, 'No adapter for this source kind.', nowIso) };
    try {
      const r = await adapter(def, {
        fetchFn: opts.fetchFn,
        companies: opts.companies,
        corsProxy: opts.prefs.corsProxy,
        baseUrl: opts.baseUrl,
        timeoutMs,
      });
      return {
        items: r.items,
        companyAsOf: r.companyAsOf,
        status: {
          sourceId: def.id,
          sourceName: def.name,
          state: 'ok',
          itemCount: r.items.length,
          message: r.message,
          generatedAt: r.generatedAt,
          checkedAt: nowIso,
        },
      };
    } catch (e) {
      return { items: [], status: failedStatus(def, explainError(e, def.kind !== 'snapshot'), nowIso) };
    }
  });

  const results = await Promise.all(runs);
  const statuses = results.map((r) => r.status);

  // A snapshot that exists but was never generated is not a "successful refresh".
  const liveOk = statuses.some((s) => s.state === 'ok' && (s.sourceId !== SNAPSHOT_SOURCE_ID || !!s.generatedAt));
  const generated = statuses.map((s) => s.generatedAt).filter((g): g is string => !!g).sort();
  const freshestSnapshot = generated.length ? (generated[generated.length - 1] as string) : null;

  // Merge with previously cached items so an offline/failed refresh never empties the dashboard.
  const merged = new Map<string, RawNewsItem>();
  const keyOf = (i: RawNewsItem) => (i.url || `${i.sourceId}|${i.headline}`);
  for (const i of previous?.items ?? []) if (!i.demo) merged.set(keyOf(i), i);
  for (const r of results) for (const i of r.items) if (!i.demo) merged.set(keyOf(i), i);
  const cutoff = now.getTime() - MAX_AGE_MS;
  const items = [...merged.values()]
    .filter((i) => Date.parse(i.publishedAt) >= cutoff)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, MAX_CACHED_ITEMS);

  // Per-company "last searched" times: keep older knowledge, let fresh data win.
  const companyAsOf: Record<string, string> = { ...(previous?.companyAsOf ?? {}) };
  for (const r of results) Object.assign(companyAsOf, r.companyAsOf ?? {});

  const cache: NewsCache = {
    items,
    statuses,
    lastAttemptAt: nowIso,
    lastSuccessAt: liveOk ? nowIso : (previous?.lastSuccessAt ?? null),
    dataAsOf: freshestSnapshot ?? previous?.dataAsOf ?? null,
    companyAsOf,
  };
  return { cache, anySuccess: liveOk };
}

export const EMPTY_CACHE: NewsCache = { items: [], statuses: [], lastSuccessAt: null, dataAsOf: null, lastAttemptAt: null, companyAsOf: {} };

export const STALE_AFTER_MS = 24 * 3600 * 1000;

export function dataFreshness(cache: NewsCache, now: number): 'none' | 'fresh' | 'stale' {
  const ref = cache.dataAsOf ?? cache.lastSuccessAt;
  if (!ref) return 'none';
  return now - Date.parse(ref) > STALE_AFTER_MS ? 'stale' : 'fresh';
}
