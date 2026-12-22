import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { AppState, NewsCache, NewsEvent } from '../types';
import { parsePricesFile } from '../services/prices';
import { parseActionsFile } from '../services/actions';
import type { ActionsFile } from '../services/actions';
import { nextVisit, parseVisit, touchVisit } from '../services/visit';
import type { PricesFile } from '../services/prices';
import { ACTIONS_CACHE_KEY, VISIT_KEY, loadState, NEWS_CACHE_KEY, PRICES_CACHE_KEY, reducer, resetStorage, saveState } from '../services/store';
import type { Action, KeyValueStorage } from '../services/store';
import { collectNews, dataFreshness, EMPTY_CACHE } from '../news/collector';
import { processNews } from '../news/pipeline';
import type { PipelineResult } from '../news/pipeline';
import { createDemoNews } from '../data/demoNews';
import { keepItem } from '../news/publishers';
import { AUTO_REFRESH_MINUTES } from '../news/sources';

function getStorage(): KeyValueStorage | null {
  try {
    const s = window.localStorage;
    const probe = '__stockbrief_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

function loadCache(storage: KeyValueStorage | null): NewsCache {
  if (!storage) return EMPTY_CACHE;
  try {
    const raw = storage.getItem(NEWS_CACHE_KEY);
    if (!raw) return EMPTY_CACHE;
    const p = JSON.parse(raw) as Partial<NewsCache>;
    if (!p || !Array.isArray(p.items)) return EMPTY_CACHE;
    return {
      items: p.items,
      statuses: Array.isArray(p.statuses) ? p.statuses : [],
      lastSuccessAt: typeof p.lastSuccessAt === 'string' ? p.lastSuccessAt : null,
      dataAsOf: typeof p.dataAsOf === 'string' ? p.dataAsOf : null,
      lastAttemptAt: typeof p.lastAttemptAt === 'string' ? p.lastAttemptAt : null,
      companyAsOf: p.companyAsOf && typeof p.companyAsOf === 'object' ? (p.companyAsOf as Record<string, string>) : {},
    };
  } catch {
    return EMPTY_CACHE;
  }
}

function loadPrices(storage: KeyValueStorage | null): PricesFile | null {
  try {
    const raw = storage?.getItem(PRICES_CACHE_KEY);
    return raw ? parsePricesFile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function loadActions(storage: KeyValueStorage | null): ActionsFile | null {
  try {
    const raw = storage?.getItem(ACTIONS_CACHE_KEY);
    return raw ? parseActionsFile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function loadVisit(storage: KeyValueStorage | null) {
  try {
    const raw = storage?.getItem(VISIT_KEY);
    return raw ? parseVisit(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export interface AppContextValue {
  state: AppState;
  dispatch: (a: Action) => void;
  persistOk: boolean;
  online: boolean;
  now: number;
  // news
  events: NewsEvent[];
  pipeline: PipelineResult['stats'];
  cache: NewsCache;
  /** Delayed prices from the scheduled snapshot (null until loaded / when unavailable). */
  prices: PricesFile | null;
  /** Recent splits and bonuses from the daily snapshot (null until loaded / when unavailable). */
  actions: ActionsFile | null;
  /** When the previous visit ended (epoch ms); null on the very first visit. Home compares new stories against it. */
  sinceVisit: number | null;
  loading: boolean;
  freshness: 'none' | 'fresh' | 'stale';
  refresh: (manual?: boolean) => Promise<void>;
  // per-event helpers
  isSaved: (e: NewsEvent) => boolean;
  isRead: (e: NewsEvent) => boolean;
  toggleSaved: (e: NewsEvent) => void;
  setRead: (e: NewsEvent, read: boolean) => void;
  resetAll: () => void;
}

const Ctx = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const storage = useMemo(getStorage, []);
  const [state, dispatchRaw] = useReducer(reducer, storage, (s: KeyValueStorage | null) => loadState(s));
  const [cache, setCache] = useState<NewsCache>(() => loadCache(storage));
  const [prices, setPrices] = useState<PricesFile | null>(() => loadPrices(storage));
  const [actions, setActions] = useState<ActionsFile | null>(() => loadActions(storage));
  // A visit lasts until the app has been idle for 30 minutes; "since" is the end of the previous one.
  const [visit] = useState(() => nextVisit(loadVisit(storage), Date.now()));
  useEffect(() => {
    const save = () => {
      try {
        storage?.setItem(VISIT_KEY, JSON.stringify(touchVisit(visit, Date.now())));
      } catch {
        /* optional */
      }
    };
    save();
    const t = window.setInterval(save, 60000);
    document.addEventListener('visibilitychange', save);
    window.addEventListener('pagehide', save);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', save);
      window.removeEventListener('pagehide', save);
    };
  }, [storage, visit]);
  const [loading, setLoading] = useState(false);
  const [persistOk, setPersistOk] = useState(storage !== null);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [now, setNow] = useState(() => Date.now());

  const dispatch = useCallback((a: Action) => dispatchRaw(a), []);

  // persist user data
  useEffect(() => {
    setPersistOk(saveState(storage, state));
  }, [state, storage]);

  // theme
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = state.prefs.theme === 'dark' || (state.prefs.theme === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151f32' : '#fbfcfa');
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [state.prefs.theme]);

  // online/offline + clock
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const t = window.setInterval(() => setNow(Date.now()), 60000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      window.clearInterval(t);
    };
  }, []);

  const stateRef = useRef(state);
  stateRef.current = state;
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const busy = useRef(false);
  // A refresh requested while another one runs is not dropped: it re-runs once
  // with the latest watchlist (otherwise changing the list mid-refresh did nothing).
  const queued = useRef<'auto' | 'manual' | null>(null);

  const refresh = useCallback(async (manual = false) => {
    if (busy.current) {
      queued.current = manual || queued.current === 'manual' ? 'manual' : 'auto';
      return;
    }
    busy.current = true;
    setLoading(true);
    try {
      // Dev only: ask the local dev server to rebuild the news snapshot first
      // (a Node process on this machine, so there is no CORS problem).
      if (import.meta.env.DEV) {
        try {
          const watch = stateRef.current.companies.map(({ name, symbol, aliases, industryKeywords }) => ({ name, symbol, aliases, industryKeywords }));
          await fetch(`${import.meta.env.BASE_URL}__refresh-news${manual ? '?force=1' : ''}`, { method: 'POST', body: JSON.stringify(watch) });
        } catch {
          /* dev helper unavailable; fall through to whatever snapshot exists */
        }
      }
      // Prices come from a static file on this site (built by the scheduled workflow).
      // The browser never calls Yahoo. In dev, the dev server may rebuild it - it skips unless the file is old.
      const pricesRequest = (async () => {
        try {
          if (import.meta.env.DEV) await fetch(`${import.meta.env.BASE_URL}__refresh-prices`).catch(() => undefined);
          const res = await fetch(`${import.meta.env.BASE_URL}data/prices.json?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
          if (!res.ok) return;
          const parsed = parsePricesFile(await res.json());
          if (!parsed) return;
          setPrices(parsed);
          try {
            storage?.setItem(PRICES_CACHE_KEY, JSON.stringify(parsed));
          } catch {
            /* cache is optional */
          }
        } catch {
          /* prices are optional: keep whatever is cached */
        }
      })();
      // Splits and bonuses: another static file, built once a day. Optional like prices.
      const actionsRequest = (async () => {
        try {
          const res = await fetch(`${import.meta.env.BASE_URL}data/actions.json?t=${Math.floor(Date.now() / 3600000)}`, { cache: 'no-store' });
          if (!res.ok) return;
          const parsed = parseActionsFile(await res.json());
          if (!parsed) return;
          setActions(parsed);
          try {
            storage?.setItem(ACTIONS_CACHE_KEY, JSON.stringify(parsed));
          } catch {
            /* cache is optional */
          }
        } catch {
          /* optional: keep whatever is cached */
        }
      })();
      const { cache: next } = await collectNews(cacheRef.current, {
        fetchFn: (url, init) => fetch(url, { signal: init?.signal, cache: 'no-store' }),
        companies: stateRef.current.companies,
        prefs: stateRef.current.prefs,
        baseUrl: import.meta.env.BASE_URL,
      });
      await pricesRequest;
      await actionsRequest;
      setCache(next);
      try {
        storage?.setItem(NEWS_CACHE_KEY, JSON.stringify(next));
      } catch {
        /* cache is optional */
      }
      setNow(Date.now());
    } finally {
      busy.current = false;
      setLoading(false);
      const next = queued.current;
      queued.current = null;
      if (next) void refreshRef.current(next === 'manual');
    }
  }, [storage]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  // Refresh once at start-up and whenever the connection comes back.
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (online) void refresh();
  }, [online, refresh]);

  // While the app is open and visible, re-read the published files every few minutes, and again when you come
  // back to the tab after being away, so a headline that arrives during a visit appears without pressing Refresh.
  // It only re-reads this site's own static files (the browser never calls a news site or Yahoo), and it is off
  // in development, where a refresh also runs the local fetch scripts.
  useEffect(() => {
    if (import.meta.env.DEV) return;
    const every = AUTO_REFRESH_MINUTES * 60000;
    let last = Date.now();
    const tick = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - last < every) return;
      last = Date.now();
      void refreshRef.current(false);
    };
    const t = window.setInterval(tick, 60000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  // When the followed companies change, rebuild the news for the new list.
  const watchKey = state.companies.map((c) => c.symbol).sort().join(',');
  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) {
      firstKey.current = false;
      return;
    }
    const t = window.setTimeout(() => void refresh(true), 2500);
    return () => window.clearTimeout(t);
  }, [watchKey, refresh]);

  const raw = useMemo(
    () => (state.prefs.demoMode ? [...cache.items, ...createDemoNews(Date.now())] : cache.items),
    [cache.items, state.prefs.demoMode]
  );
  const kept = useMemo(() => raw.filter((i) => keepItem(i, { publishers: state.prefs.publishers })), [raw, state.prefs.publishers]);
  const processed = useMemo(() => processNews(kept, state.companies), [kept, state.companies]);

  const isSaved = useCallback(
    (e: NewsEvent) => {
      if (state.saved[e.id]) return true;
      const ids = new Set(e.items.map((i) => i.id));
      return Object.values(state.saved).some((s) => s.itemIds.some((id) => ids.has(id)));
    },
    [state.saved]
  );
  const isRead = useCallback((e: NewsEvent) => e.items.every((i) => state.read[i.id] === true), [state.read]);

  const toggleSaved = useCallback(
    (e: NewsEvent) => {
      const ids = new Set(e.items.map((i) => i.id));
      const existing = Object.entries(state.saved).find(([k, s]) => k === e.id || s.itemIds.some((id) => ids.has(id)));
      if (existing) {
        dispatchRaw({ type: 'story/toggleSaved', eventId: existing[0], story: existing[1] });
        return;
      }
      const lead = e.items.find((i) => i.url) ?? e.items[0];
      dispatchRaw({
        type: 'story/toggleSaved',
        eventId: e.id,
        story: {
          itemIds: e.items.map((i) => i.id),
          headline: e.headline,
          url: lead?.url ?? '',
          sourceName: lead?.sourceName ?? '',
          publishedAt: e.publishedAt,
          symbols: e.symbols,
          savedAt: new Date().toISOString(),
          demo: e.demo,
        },
      });
    },
    [state.saved]
  );

  const setRead = useCallback((e: NewsEvent, read: boolean) => dispatchRaw({ type: 'read/mark', ids: e.items.map((i) => i.id), read }), []);

  const resetAll = useCallback(() => {
    resetStorage(storage);
    dispatchRaw({ type: 'data/reset' });
    setCache(EMPTY_CACHE);
    setPrices(null);
    setActions(null);
  }, [storage]);

  const value: AppContextValue = {
    state,
    dispatch,
    persistOk,
    online,
    now,
    events: processed.events,
    pipeline: processed.stats,
    cache,
    prices,
    actions,
    sinceVisit: visit.since,
    loading,
    freshness: dataFreshness(cache, now),
    refresh,
    isSaved,
    isRead,
    toggleSaved,
    setRead,
    resetAll,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
