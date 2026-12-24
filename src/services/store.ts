import type { AppState, Company, HoldingStatus, Preferences, SavedStory, Transaction } from '../types';
import type { ImportPlan } from './importCsv';
import { newId } from '../utils/id';
import { normalizeDomain, splitList } from './portfolio';

export const STORAGE_KEY = 'stockbrief:state:v1';
export const CORRUPT_BACKUP_KEY = 'stockbrief:state:corrupt-backup';
export const NEWS_CACHE_KEY = 'stockbrief:news-cache:v1';
export const PRICES_CACHE_KEY = 'stockbrief:prices:v1';
export const ACTIONS_CACHE_KEY = 'stockbrief:actions:v1';
export const VISIT_KEY = 'stockbrief:visit:v1';
export const EXPORT_APP_NAME = 'StockBrief';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

import { DEFAULT_PUBLISHER_IDS } from '../news/publishers';

export const DEFAULT_PREFS: Preferences = {
  theme: 'system',
  demoMode: false,
  showLogos: true,
  briefingWindow: '24h',
  corsProxy: '',
  sources: {},
  publishers: DEFAULT_PUBLISHER_IDS,
};

export function createInitialState(): AppState {
  // New users start with nothing followed; they pick companies on the Discover page.
  return { version: 1, companies: [], saved: {}, read: {}, prefs: { ...DEFAULT_PREFS } };
}

// ---------------------------------------------------------------------------
// Reducer (pure, unit-tested)
// ---------------------------------------------------------------------------

export type Action =
  | { type: 'company/add'; company: Omit<Company, 'id'> & { id?: string } }
  | { type: 'company/update'; id: string; patch: Partial<Omit<Company, 'id'>> }
  | { type: 'company/remove'; id: string }
  | { type: 'company/setStatus'; id: string; status: HoldingStatus }
  | { type: 'tx/add'; companyId: string; tx: Omit<Transaction, 'id'> }
  | { type: 'tx/update'; companyId: string; txId: string; patch: Partial<Omit<Transaction, 'id'>> }
  | { type: 'tx/remove'; companyId: string; txId: string }
  | { type: 'portfolio/import'; plan: ImportPlan }
  | { type: 'story/toggleSaved'; eventId: string; story: SavedStory }
  | { type: 'read/mark'; ids: string[]; read: boolean }
  | { type: 'prefs/set'; patch: Partial<Preferences> }
  | { type: 'data/replace'; state: AppState }
  | { type: 'data/reset' };

const MAX_READ = 3000;

function mapCompany(state: AppState, id: string, fn: (c: Company) => Company): AppState {
  return { ...state, companies: state.companies.map((c) => (c.id === id ? fn(c) : c)) };
}

function uniqueId(base: string, taken: Set<string>): string {
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'company';
  if (!taken.has(clean)) return clean;
  let i = 2;
  while (taken.has(`${clean}${i}`)) i++;
  return `${clean}${i}`;
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'company/add': {
      const taken = new Set(state.companies.map((c) => c.id));
      const id = action.company.id && !taken.has(action.company.id) ? action.company.id : uniqueId(action.company.symbol, taken);
      return { ...state, companies: [...state.companies, { ...action.company, id }] };
    }
    case 'company/update':
      return mapCompany(state, action.id, (c) => ({ ...c, ...action.patch }));
    case 'company/remove':
      return { ...state, companies: state.companies.filter((c) => c.id !== action.id) };
    case 'company/setStatus':
      return mapCompany(state, action.id, (c) => ({ ...c, status: action.status }));
    case 'tx/add':
      return mapCompany(state, action.companyId, (c) => ({
        ...c,
        transactions: [...c.transactions, { ...action.tx, id: newId('tx') }],
      }));
    case 'tx/update':
      return mapCompany(state, action.companyId, (c) => ({
        ...c,
        transactions: c.transactions.map((t) =>
          t.id === action.txId ? { ...t, ...action.patch, isSample: undefined } : t
        ),
      }));
    case 'tx/remove':
      return mapCompany(state, action.companyId, (c) => ({
        ...c,
        transactions: c.transactions.filter((t) => t.id !== action.txId),
      }));
    case 'portfolio/import': {
      let companies = state.companies;
      for (const pc of action.plan.companies) {
        const txs: Transaction[] = pc.txs.map((t) => ({ ...t, id: newId('tx') }));
        const have = pc.existingId ? companies.find((c) => c.id === pc.existingId) : undefined;
        if (have) {
          companies = companies.map((c) =>
            c.id === have.id ? { ...c, status: 'OWNED' as const, transactions: pc.replace ? txs : [...c.transactions, ...txs] } : c
          );
        } else {
          const taken = new Set(companies.map((c) => c.id));
          const base = companyFromListing(pc.symbol, pc.name, 'OWNED');
          companies = [...companies, { ...base, id: uniqueId(pc.symbol, taken), transactions: txs }];
        }
      }
      return { ...state, companies };
    }
    case 'story/toggleSaved': {
      const saved = { ...state.saved };
      if (saved[action.eventId]) delete saved[action.eventId];
      else saved[action.eventId] = action.story;
      return { ...state, saved };
    }
    case 'read/mark': {
      const read = { ...state.read };
      for (const id of action.ids) {
        if (action.read) read[id] = true;
        else delete read[id];
      }
      const keys = Object.keys(read);
      if (keys.length > MAX_READ) for (const k of keys.slice(0, keys.length - MAX_READ)) delete read[k];
      return { ...state, read };
    }
    case 'prefs/set':
      return { ...state, prefs: { ...state.prefs, ...action.patch } };
    case 'data/replace':
      return action.state;
    case 'data/reset':
      return createInitialState();
    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Validation / sanitising of untrusted JSON (localStorage or imported files)
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function sanitizeTransaction(v: unknown): Transaction | null {
  if (!isObj(v)) return null;
  const quantity = num(v.quantity);
  const price = num(v.price);
  if (quantity === null || price === null || quantity <= 0 || price <= 0) return null;
  const t: Transaction = { id: str(v.id) || newId('tx'), date: str(v.date), quantity, price };
  if (v.isSample === true) t.isSample = true;
  if (v.side === 'SELL') t.side = 'SELL';
  return t;
}

function sanitizeCompany(v: unknown): Company | null {
  if (!isObj(v)) return null;
  const name = str(v.name).trim();
  const symbol = str(v.symbol).trim().toUpperCase();
  if (!name || !symbol) return null;
  const exchange = v.exchange === 'BSE' ? 'BSE' : 'NSE';
  let status: HoldingStatus = v.status === 'OWNED' ? 'OWNED' : 'WATCHLIST';
  const all = Array.isArray(v.transactions) ? v.transactions.map(sanitizeTransaction).filter((t): t is Transaction => t !== null) : [];
  // Migration: earlier versions shipped an untouched SAMPLE purchase. It was never the user's data,
  // so drop it, and if that leaves an "Owned" company with no real purchase, it goes back to the watchlist.
  const txs = all.filter((t) => !t.isSample);
  if (status === 'OWNED' && txs.length === 0 && all.length > 0) status = 'WATCHLIST';
  return {
    id: str(v.id) || symbol.toLowerCase(),
    ...(normalizeDomain(str(v.website)) ? { website: normalizeDomain(str(v.website)) as string } : {}),
    name,
    symbol,
    exchange,
    status,
    aliases: strList(v.aliases),
    industryKeywords: strList(v.industryKeywords),
    thesis: str(v.thesis),
    horizon: str(v.horizon),
    notes: str(v.notes),
    transactions: txs,
  };
}

function sanitizeSaved(v: unknown): Record<string, SavedStory> {
  const out: Record<string, SavedStory> = {};
  if (!isObj(v)) return out;
  for (const [k, s] of Object.entries(v)) {
    if (!isObj(s)) continue;
    out[k] = {
      itemIds: strList(s.itemIds),
      headline: str(s.headline),
      url: str(s.url),
      sourceName: str(s.sourceName),
      publishedAt: str(s.publishedAt),
      symbols: strList(s.symbols),
      savedAt: str(s.savedAt),
      demo: s.demo === true,
    };
  }
  return out;
}

function sanitizePrefs(v: unknown): Preferences {
  const p: Preferences = { ...DEFAULT_PREFS, sources: {} };
  if (!isObj(v)) return p;
  if (v.theme === 'light' || v.theme === 'dark' || v.theme === 'system') p.theme = v.theme;
  if (typeof v.demoMode === 'boolean') p.demoMode = v.demoMode;
  if (typeof v.showLogos === 'boolean') p.showLogos = v.showLogos;
  if (v.briefingWindow === '24h' || v.briefingWindow === '48h') p.briefingWindow = v.briefingWindow;
  else if (v.briefingWindow === '7d' || v.briefingWindow === '30d' || v.briefingWindow === 'all') p.briefingWindow = '48h'; // older, longer windows no longer exist
  if (typeof v.corsProxy === 'string') p.corsProxy = v.corsProxy.trim();
  if (Array.isArray(v.publishers)) p.publishers = v.publishers.filter((x): x is string => typeof x === 'string' && DEFAULT_PUBLISHER_IDS.includes(x));
  if (isObj(v.sources)) for (const [k, val] of Object.entries(v.sources)) if (typeof val === 'boolean') p.sources[k] = val;
  return p;
}

export function sanitizeState(v: unknown): AppState | null {
  if (!isObj(v) || !Array.isArray(v.companies)) return null;
  const seen = new Set<string>();
  const companies: Company[] = [];
  for (const raw of v.companies) {
    const c = sanitizeCompany(raw);
    if (!c) continue;
    let id = c.id;
    let i = 2;
    while (seen.has(id)) id = `${c.id}${i++}`;
    seen.add(id);
    companies.push({ ...c, id });
  }
  const read: Record<string, true> = {};
  if (isObj(v.read)) for (const [k, val] of Object.entries(v.read)) if (val === true) read[k] = true;
  return { version: 1, companies, saved: sanitizeSaved(v.saved), read, prefs: sanitizePrefs(v.prefs) };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export function loadState(storage: KeyValueStorage | null): AppState {
  if (!storage) return createInitialState();
  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return createInitialState();
  }
  if (!raw) return createInitialState();
  try {
    const parsed: unknown = JSON.parse(raw);
    const state = sanitizeState(isObj(parsed) && 'state' in parsed ? parsed.state : parsed);
    if (state) return state;
  } catch {
    /* fall through to backup */
  }
  try {
    storage.setItem(CORRUPT_BACKUP_KEY, raw);
  } catch {
    /* ignore */
  }
  return createInitialState();
}

/** Returns false when the browser refused the write (quota, private mode). */
export function saveState(storage: KeyValueStorage | null, state: AppState): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function resetStorage(storage: KeyValueStorage | null): void {
  if (!storage) return;
  for (const k of [STORAGE_KEY, CORRUPT_BACKUP_KEY, NEWS_CACHE_KEY, PRICES_CACHE_KEY, ACTIONS_CACHE_KEY, VISIT_KEY]) {
    try {
      storage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export function exportJson(state: AppState, now: Date = new Date()): string {
  return JSON.stringify({ app: EXPORT_APP_NAME, formatVersion: 1, exportedAt: now.toISOString(), state }, null, 2);
}

export function parseImport(text: string): { ok: true; state: AppState } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  if (!isObj(parsed)) return { ok: false, error: 'Unexpected file contents.' };
  if (parsed.app !== EXPORT_APP_NAME) return { ok: false, error: 'This does not look like a StockBrief export.' };
  const state = sanitizeState(parsed.state);
  if (!state) return { ok: false, error: 'The export has no valid company list.' };
  return { ok: true, state };
}

const shortCompanyName = (n: string) => n.replace(/\s+(limited|ltd\.?)$/i, '').trim();

/** A company picked from a listing (e.g. NIFTY 500) rather than typed in. */
export function companyFromListing(symbol: string, name: string, status: HoldingStatus): Omit<Company, 'id'> {
  const short = shortCompanyName(name);
  return {
    name: short,
    symbol: symbol.toUpperCase(),
    exchange: 'NSE',
    status,
    aliases: [...new Set([short, name])],
    industryKeywords: [],
    thesis: '',
    horizon: '',
    notes: '',
    transactions: [],
  };
}

export function companyFromForm(f: {
  name: string;
  symbol: string;
  exchange: 'NSE' | 'BSE';
  status: HoldingStatus;
  aliases: string;
  industryKeywords: string;
  website?: string;
}): Omit<Company, 'id'> {
  const website = normalizeDomain(f.website ?? '');
  return {
    ...(website ? { website } : {}),
    name: f.name.trim(),
    symbol: f.symbol.trim().toUpperCase(),
    exchange: f.exchange,
    status: f.status,
    aliases: splitList(f.aliases),
    industryKeywords: splitList(f.industryKeywords),
    thesis: '',
    horizon: '',
    notes: '',
    transactions: [],
  };
}
