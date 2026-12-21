/**
 * Builds public/data/actions.json: recent splits and bonus issues for every NIFTY 500 company (plus the
 * default and extra ones), from Yahoo's unofficial chart endpoint (`events=splits`; a bonus is reported as a split).
 * Runs in Node only: the browser never calls Yahoo, it reads the static file.
 *
 * Yahoo is called SPARSELY. This needs one request per company (the endpoint does not batch), so:
 *  - it runs at most once a day (skipped when the stored file is under 20 hours old),
 *  - one request at a time with a pause, and it stops at the first throttling answer (429 / 403),
 *  - a company whose request failed keeps what the previous file had.
 * `--force` (or FORCE_ACTIONS=1) overrides the once-a-day skip, never a throttling stop.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NIFTY500 } from '../src/data/nifty500';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import type { ActionsFile, CorporateAction } from '../src/services/actions';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const ACTIONS_FILE = resolve(ROOT, 'public/data/actions.json');
const EXTRA = resolve(ROOT, 'config/extra-companies.json');
const UA = 'StockBriefBot/1.0 (personal, non-commercial; splits and bonuses, once a day)';
const PAUSE_MS = 500;
const MIN_AGE_MS = 20 * 3600 * 1000;
const KEEP_DAYS = 180;

/** Yahoo chart answer -> splits. Bad entries are skipped; an answer with no events is an empty list. */
export function parseSplits(json: unknown): CorporateAction[] {
  const result = (json as { chart?: { result?: Array<{ events?: { splits?: Record<string, { date?: number; numerator?: number; denominator?: number }> } }> | null } })?.chart?.result?.[0];
  const splits = result?.events?.splits;
  if (!splits || typeof splits !== 'object') return [];
  const out: CorporateAction[] = [];
  for (const s of Object.values(splits)) {
    if (!s || typeof s.date !== 'number' || typeof s.numerator !== 'number' || typeof s.denominator !== 'number') continue;
    if (!(s.numerator > 0) || !(s.denominator > 0) || s.numerator === s.denominator) continue;
    out.push({ date: new Date(s.date * 1000).toISOString().slice(0, 10), numerator: s.numerator, denominator: s.denominator });
  }
  return out.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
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

async function readPrevious(): Promise<ActionsFile | null> {
  try {
    const j = JSON.parse(await readFile(ACTIONS_FILE, 'utf8')) as ActionsFile;
    return j && typeof j.generatedAt === 'string' && j.actions ? j : null;
  } catch {
    return null;
  }
}

export interface ActionsResult {
  ok: boolean;
  skipped?: boolean;
  requests: number;
  companies: number;
}

export interface ActionsOptions {
  force?: boolean;
  log?: boolean;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Test hook: replaces the network call. */
  fetchJson?: (symbol: string) => Promise<{ status: number; json: unknown }>;
  symbols?: string[];
  outFile?: string;
}

let inflight: Promise<ActionsResult> | null = null;

export function buildActions(opts: ActionsOptions = {}): Promise<ActionsResult> {
  if (opts.outFile || opts.fetchJson) return run(opts); // tests run in isolation
  inflight ??= run(opts).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function run(opts: ActionsOptions): Promise<ActionsResult> {
  const log = opts.log === false ? () => {} : (...a: unknown[]) => console.log('[actions]', ...a);
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const file = opts.outFile ?? ACTIONS_FILE;
  const previous = opts.outFile ? await readJson(file) : await readPrevious();
  const force = opts.force === true || process.env.FORCE_ACTIONS === '1';
  if (!force && previous && now() - Date.parse(previous.generatedAt) < MIN_AGE_MS) {
    log(`skipped: the stored file from ${previous.generatedAt} is under 20 hours old`);
    return { ok: true, skipped: true, requests: 0, companies: Object.keys(previous.actions).length };
  }

  const fetchJson =
    opts.fetchJson ??
    (async (symbol: string) => {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.NS?range=1y&interval=3mo&events=splits`;
      const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
      return { status: res.status, json: res.status === 200 ? await res.json().catch(() => null) : null };
    });

  const symbols = opts.symbols ?? (await symbolsToFetch());
  const cutoff = now() - KEEP_DAYS * 24 * 3600 * 1000;
  const actions: Record<string, CorporateAction[]> = {};
  let requests = 0;
  let done = 0;
  for (const [i, symbol] of symbols.entries()) {
    requests++;
    try {
      const { status, json } = await fetchJson(symbol);
      if (status === 429 || status === 403) {
        log(`stopped after HTTP ${status} (throttled) at ${i + 1}/${symbols.length}; keeping what was collected so far`);
        break;
      }
      if (status === 200) {
        const recent = parseSplits(json).filter((a) => Date.parse(a.date) >= cutoff);
        if (recent.length) actions[symbol] = recent;
        done++;
      } else if (status !== 404) {
        log(`${symbol}: HTTP ${status}`);
        if (previous?.actions[symbol]) actions[symbol] = previous.actions[symbol] as CorporateAction[];
      } else {
        done++; // not on Yahoo under this symbol: nothing to flag
      }
    } catch (e) {
      log(`${symbol}: ${(e as Error).message}`);
      if (previous?.actions[symbol]) actions[symbol] = previous.actions[symbol] as CorporateAction[];
    }
    if (i < symbols.length - 1) await sleep(PAUSE_MS);
  }

  if (!done) {
    log('nothing received; leaving any previous file untouched');
    return { ok: false, requests, companies: 0 };
  }
  // A run that stopped early must not erase what the previous file knew about the symbols it never reached.
  const reached = new Set(symbols.slice(0, requests));
  for (const [sym, list] of Object.entries(previous?.actions ?? {})) if (!reached.has(sym) && !actions[sym]) actions[sym] = list;
  const out: ActionsFile = { generatedAt: new Date(now()).toISOString(), actions };
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(out) + '\n');
  log(`wrote ${Object.keys(actions).length} companies with a recent split or bonus, from ${requests} requests`);
  return { ok: true, requests, companies: Object.keys(actions).length };
}

async function readJson(file: string): Promise<ActionsFile | null> {
  try {
    const j = JSON.parse(await readFile(file, 'utf8')) as ActionsFile;
    return j && typeof j.generatedAt === 'string' && j.actions ? j : null;
  } catch {
    return null;
  }
}

const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  buildActions({ force: process.argv.includes('--force') }).catch((e) => {
    console.error(e);
    process.exitCode = 0; // optional data: never fail the workflow
  });
}
