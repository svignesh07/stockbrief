/**
 * Builds public/data/news-feed.json from the feeds in src/news/sources.ts.
 *
 * Runs in Node 20+ (built-in fetch), either locally (`npm run fetch-news`) or
 * on a schedule in GitHub Actions. This is the "external processing" step:
 * most publishers do not send CORS headers, so a browser cannot read their
 * feeds directly, but a Node process can. The output is a plain static file.
 *
 * Politeness: identifies itself, requests each feed once per run, pauses
 * between per-company searches, stores headline + link + <=280 char snippet only.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import { feedToRaw } from '../src/news/parsers/rss';
import { SOURCES } from '../src/news/sources';
import { DEFAULT_PUBLISHER_IDS, keepItem } from '../src/news/publishers';
import { mergeItems } from '../src/news/merge';
import type { Company, RawNewsItem } from '../src/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'public/data/news-feed.json');
const EXTRA = resolve(ROOT, 'config/extra-companies.json');
const UA = 'StockBriefBot/1.0 (personal, non-commercial headline reader; respects robots/terms)';
const TIMEOUT_MS = 20000;
const KEEP_DAYS = 2;
const MAX_ITEMS = 500;
/** Pause between feeds so several feeds from one publisher are not requested back to back. */
const FEED_PAUSE_MS = 1200;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface SourceReport {
  id: string;
  ok: boolean;
  count: number;
  error?: string;
}

async function getText(url: string): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export interface SnapshotResult {
  ok: boolean;
  written: number;
  fetched: number;
  reports: SourceReport[];
}

async function loadCompanies(): Promise<Company[]> {
  const companies = createDefaultCompanies();
  try {
    const extra = JSON.parse(await readFile(EXTRA, 'utf8')) as Array<{ name: string; symbol: string; aliases?: string[]; industryKeywords?: string[] }>;
    for (const e of extra) {
      if (!e.name || !e.symbol || companies.some((c) => c.symbol.toUpperCase() === e.symbol.toUpperCase())) continue;
      companies.push({
        id: e.symbol.toLowerCase(),
        name: e.name,
        symbol: e.symbol.toUpperCase(),
        exchange: 'NSE',
        status: 'WATCHLIST',
        aliases: e.aliases ?? [],
        industryKeywords: e.industryKeywords ?? [],
        thesis: '',
        horizon: '',
        notes: '',
        transactions: [],
      });
    }
  } catch {
    /* no extra companies file - fine */
  }
  return companies;
}

/** `companies` = the user's watchlist (dev server passes it); omitted = defaults + config/extra-companies.json. */
export async function buildSnapshot(opts: { log?: boolean; companies?: Company[] } = {}): Promise<SnapshotResult> {
  const log = opts.log === false ? () => {} : (...a: unknown[]) => console.log(...a);
  const companies = opts.companies?.length ? opts.companies : await loadCompanies();
  const collected: RawNewsItem[] = [];
  const reports: SourceReport[] = [];

  // Feeds from different publishers are fetched in parallel; feeds from the SAME site are fetched one after
  // another with a pause between them, so no site sees a burst. One request per feed per run. Company-specific
  // searches live in scripts/fetch-company-news.ts (budgeted and throttle-safe).
  const byHost = new Map<string, typeof SOURCES>();
  for (const def of SOURCES) {
    if (!def.inSnapshot || !def.url) continue;
    const host = new URL(def.url).hostname.replace(/^www\./, '');
    byHost.set(host, [...(byHost.get(host) ?? []), def]);
  }
  const results = new Map<string, { report: SourceReport; items: RawNewsItem[] }>();
  await Promise.all(
    [...byHost.values()].map(async (defs) => {
      for (const [n, def] of defs.entries()) {
        if (n > 0) await sleep(FEED_PAUSE_MS);
        try {
          const xml = await getText(def.url as string);
          const items: RawNewsItem[] = feedToRaw(xml, { sourceId: def.id, sourceName: def.name, sourceType: def.type }).items;
          results.set(def.id, { report: { id: def.id, ok: true, count: items.length }, items });
        } catch (e) {
          results.set(def.id, { report: { id: def.id, ok: false, count: 0, error: (e as Error).message }, items: [] });
        }
      }
    })
  );
  for (const def of SOURCES) {
    const r = results.get(def.id);
    if (!r) continue;
    reports.push(r.report);
    collected.push(...r.items);
    log(`[news] ${def.id}: ${r.report.ok ? 'ok' : 'FAILED'} ${JSON.stringify(r.report)}`);
  }

  // The general market feeds are kept whole (they are small): the app filters them
  // in the browser against whatever the user follows, so a company followed AFTER
  // this snapshot was built still finds its stories.
  let previous: RawNewsItem[] = [];
  try {
    const old = JSON.parse(await readFile(OUT, 'utf8')) as { items?: RawNewsItem[] };
    if (Array.isArray(old.items)) previous = old.items;
  } catch {
    /* first run: nothing to carry forward */
  }
  const relevant = mergeItems(
    previous.filter((i) => keepItem(i, { publishers: DEFAULT_PUBLISHER_IDS })),
    collected.filter((i) => keepItem(i, { publishers: DEFAULT_PUBLISHER_IDS })),
    Date.now(),
    KEEP_DAYS * 24 * 3600 * 1000,
    MAX_ITEMS
  );

  const anyOk = reports.some((r) => r.ok);
  if (!anyOk) {
    // Do not overwrite a previous good snapshot with an empty one.
    console.error('[news] All sources failed; leaving the existing snapshot untouched. Check your internet/proxy/firewall.');
    return { ok: false, written: 0, fetched: collected.length, reports };
  }

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), symbols: companies.map((c) => c.symbol), sources: reports, items: relevant }, null, 1) + '\n');
  log(`[news] Wrote ${relevant.length} relevant items from ${collected.length} fetched to ${OUT}`);
  return { ok: true, written: relevant.length, fetched: collected.length, reports };
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  buildSnapshot().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
}

export const SNAPSHOT_FILE = OUT;
