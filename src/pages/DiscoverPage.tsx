import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { CompanyLogo, Monogram } from '../components/CompanyLogo';
import { Check, Plus, Search, X } from '../components/icons';
import { NIFTY500, type IndexEntry } from '../data/nifty500';
import type { Company } from '../types';

const shortName = (n: string) => n.replace(/\s+(limited|ltd\.?)$/i, '').trim();
const industryBySymbol = new Map(NIFTY500.map(([sym, , ind]) => [sym.toUpperCase(), ind]));

// Lower-cased "symbol name" built once, so a keystroke is one includes() per row.
const INDEX = NIFTY500.map((entry) => ({ entry, hay: `${entry[0]} ${entry[1]}`.toLowerCase() }));
const INDUSTRIES = [...new Set(NIFTY500.map((e) => e[2]))].sort();
const PAGE_SIZE = 100;

type Tab = 'following' | 'browse';

function toCompany(sym: string, name: string): Omit<Company, 'id'> {
  const short = shortName(name);
  return {
    name: short,
    symbol: sym.toUpperCase(),
    exchange: 'NSE',
    status: 'WATCHLIST',
    aliases: [...new Set([short, name])],
    industryKeywords: [],
    thesis: '',
    horizon: '',
    notes: '',
    transactions: [],
  };
}

interface BrowseRowProps {
  entry: IndexEntry;
  existing: Company | undefined;
  onFollow: (sym: string, name: string) => void;
  onUnfollow: (c: Company) => void;
}

// Memoised: following one company re-renders that row only, not all 500.
// content-visibility lets the browser skip layout/paint for rows that are off screen.
const BrowseRow = memo(function BrowseRow({ entry: [sym, name, ind], existing, onFollow, onUnfollow }: BrowseRowProps) {
  const owned = existing?.status === 'OWNED';
  return (
    <li className="flex items-center gap-3 px-3 py-2.5" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 56px' }}>
      <Monogram name={shortName(name)} symbol={sym} size={32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{shortName(name)}</div>
        <div className="muted truncate text-xs">
          {sym} &middot; {ind}
        </div>
      </div>
      {owned ? (
        <span className="muted text-xs">Owned</span>
      ) : existing ? (
        <button type="button" className="btn btn-ghost" onClick={() => onUnfollow(existing)} aria-label={`Unfollow ${name}`}>
          <Check size={16} /> Following
        </button>
      ) : (
        <button type="button" className="btn btn-primary" onClick={() => onFollow(sym, name)} aria-label={`Follow ${name}`}>
          <Plus size={16} /> Follow
        </button>
      )}
    </li>
  );
});

/** Your followed companies first (with easy unfollow + undo); NIFTY 500 browser second. */
export function DiscoverPage() {
  const { state, dispatch } = useApp();
  const [tab, setTab] = useState<Tab>(() => (state.companies.length > 0 ? 'following' : 'browse'));
  const [q, setQ] = useState('');
  const [industry, setIndustry] = useState('');
  const [undo, setUndo] = useState<Company | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const bySymbol = useMemo(() => new Map(state.companies.map((c) => [c.symbol.toUpperCase(), c])), [state.companies]);
  // The input stays instant; the (long) list catches up when the browser is free.
  const needle = useDeferredValue(q.trim().toLowerCase());
  const filtering = needle !== '' || industry !== '';

  const followed = useMemo(
    () =>
      state.companies
        .filter((c) => !needle || `${c.symbol} ${c.name}`.toLowerCase().includes(needle))
        .sort((a, b) => Number(b.status === 'OWNED') - Number(a.status === 'OWNED') || a.name.localeCompare(b.name)),
    [state.companies, needle]
  );

  const browse = useMemo(
    () => INDEX.filter(({ entry, hay }) => (!industry || entry[2] === industry) && (!needle || hay.includes(needle))).map((x) => x.entry),
    [needle, industry]
  );
  // Unfiltered, show the first page only; any search or industry filter shows every match.
  const visible = filtering ? browse : browse.slice(0, limit);

  // The undo prompt disappears by itself.
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 8000);
    return () => window.clearTimeout(t);
  }, [undo]);

  const follow = useCallback((sym: string, name: string) => dispatch({ type: 'company/add', company: toCompany(sym, name) }), [dispatch]);

  const unfollow = useCallback(
    (c: Company) => {
      dispatch({ type: 'company/remove', id: c.id });
      setUndo(c);
    },
    [dispatch]
  );

  const restore = () => {
    if (undo) dispatch({ type: 'company/add', company: undo });
    setUndo(null);
  };

  const tabBtn = (id: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={`min-h-10 flex-1 whitespace-nowrap rounded-md px-4 text-sm font-medium ${
        tab === id ? 'bg-navy-700 text-white dark:bg-navy-500' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4 pb-16">
      <header>
        <h1 className="text-2xl font-bold">Discover</h1>
        <p className="muted mt-1">Follow a company to add it to your watchlist and get its news.</p>
      </header>

      <div role="tablist" aria-label="Companies" className="flex rounded-lg border border-rule bg-paper p-0.5 dark:border-line-dark dark:bg-card-dark">
        {tabBtn('following', `Following (${state.companies.length})`)}
        {tabBtn('browse', 'Browse NIFTY 500')}
      </div>

      <div className="space-y-2">
        <label className="relative block">
          <span className="sr-only">Search companies</span>
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={tab === 'following' ? 'Search companies you follow' : 'Search by name or symbol'}
            data-testid="discover-search"
          />
        </label>
        {tab === 'browse' && (
          <div className="flex flex-wrap items-center gap-3">
            <select className="input w-auto max-w-full" value={industry} onChange={(e) => setIndustry(e.target.value)} aria-label="Industry">
              <option value="">All industries</option>
              {INDUSTRIES.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
            <span className="muted ml-auto text-xs">{browse.length} shown</span>
          </div>
        )}
      </div>

      {tab === 'following' ? (
        <ul className="divide-y divide-rule rounded-xl border border-rule dark:divide-line-dark dark:border-line-dark" data-testid="following-list">
          {followed.map((c) => {
            const owned = c.status === 'OWNED';
            const ind = industryBySymbol.get(c.symbol.toUpperCase());
            return (
              <li key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                <CompanyLogo company={c} size={32} />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => navigate(`/company/${c.id}`)}>
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="muted truncate text-xs">
                    {c.symbol}
                    {ind ? ` · ${ind}` : ''}
                  </div>
                </button>
                {owned ? (
                  <span className="chip" title="Owned companies are managed from their company page">
                    Owned
                  </span>
                ) : (
                  <button type="button" className="btn btn-ghost" onClick={() => unfollow(c)} aria-label={`Unfollow ${c.name}`}>
                    <X size={16} /> Unfollow
                  </button>
                )}
              </li>
            );
          })}
          {!followed.length && (
            <li className="p-6 text-center text-sm">
              {state.companies.length ? (
                <span className="muted">No followed company matches &ldquo;{q}&rdquo;.</span>
              ) : (
                <>
                  <p className="muted">You are not following any company yet.</p>
                  <button type="button" className="btn btn-primary mt-3" onClick={() => setTab('browse')}>
                    Browse NIFTY 500
                  </button>
                </>
              )}
            </li>
          )}
        </ul>
      ) : (
        <>
          <ul className="divide-y divide-rule rounded-xl border border-rule dark:divide-line-dark dark:border-line-dark">
            {visible.map((entry) => (
              <BrowseRow key={entry[0]} entry={entry} existing={bySymbol.get(entry[0].toUpperCase())} onFollow={follow} onUnfollow={unfollow} />
            ))}
            {!browse.length && <li className="muted p-4 text-center text-sm">No companies match.</li>}
          </ul>
          {visible.length < browse.length && (
            <div className="text-center">
              <p className="muted mb-2 text-xs">
                Showing {visible.length} of {browse.length}. Search to find any company.
              </p>
              <button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + PAGE_SIZE)}>
                Show {Math.min(PAGE_SIZE, browse.length - visible.length)} more
              </button>
            </div>
          )}
        </>
      )}

      {undo && (
        <div role="status" className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg sm:bottom-6">
          <span>Unfollowed {undo.name}.</span>
          <button type="button" className="font-semibold underline" onClick={restore}>
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
