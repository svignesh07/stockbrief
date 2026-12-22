import { useMemo } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { NIFTY500 } from '../data/nifty500';
import { inWindow } from '../news/filters';
import { recentActions } from '../services/actions';
import { changeFor, topMovers } from '../services/movers';
import type { Mover } from '../services/movers';
import { formatSignedPct } from '../services/networth';
import { formatInr, timeAgo } from '../utils/format';
import { TrendingDown, TrendingUp } from './icons';

const NAMES = new Map(NIFTY500.map(([sym, name]) => [sym.toUpperCase(), name.replace(/\s+(ltd|limited)\.?$/i, '')]));

/** What arrived since the previous visit, as counts per company. No story text: that lives on News and company pages. */
export function SinceLastVisit() {
  const { state, events, now, sinceVisit, actions } = useApp();
  const mine = useMemo(() => new Map(state.companies.map((c) => [c.symbol.toUpperCase(), c])), [state.companies]);

  const summary = useMemo(() => {
    if (sinceVisit === null) return null;
    const fresh = events.filter(
      (e) => e.relevance === 'direct' && Date.parse(e.publishedAt) > sinceVisit && inWindow(e.publishedAt, '48h', now) && e.symbols.some((s) => mine.has(s.toUpperCase()))
    );
    const perCompany = new Map<string, number>();
    for (const e of fresh) for (const s of e.symbols) if (mine.has(s.toUpperCase())) perCompany.set(s.toUpperCase(), (perCompany.get(s.toUpperCase()) ?? 0) + 1);
    const flagged = [...mine.keys()].filter((s) => recentActions(actions, s, now).some((a) => Date.parse(a.date) + 24 * 3600e3 > sinceVisit));
    return {
      total: fresh.length,
      high: fresh.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length,
      companies: [...perCompany.entries()].sort((a, b) => b[1] - a[1]),
      flagged,
    };
  }, [events, mine, now, sinceVisit, actions]);

  if (!summary || state.companies.length === 0) return null;
  const when = timeAgo(new Date(sinceVisit as number).toISOString(), now);
  return (
    <section aria-label="Since your last visit" data-testid="since-visit">
      <h2 className="section-title">Since your last visit</h2>
      <div className="card">
        {summary.total === 0 && summary.flagged.length === 0 ? (
          <p className="muted">Nothing new about your companies since {when}.</p>
        ) : (
          <>
            <p className="text-sm">
              {summary.total > 0 ? (
                <>
                  <strong className="tabular-nums">{summary.total}</strong> new {summary.total === 1 ? 'story' : 'stories'} about{' '}
                  <strong className="tabular-nums">{summary.companies.length}</strong> of your companies since {when}
                  {summary.high > 0 && (
                    <>
                      , <strong className="tabular-nums">{summary.high}</strong> high priority
                    </>
                  )}
                  .
                </>
              ) : (
                <>No new stories about your companies since {when}.</>
              )}
              {summary.flagged.length > 0 && <> {summary.flagged.length === 1 ? 'A company has' : `${summary.flagged.length} companies have`} a new split or bonus.</>}
            </p>
            {summary.companies.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {summary.companies.slice(0, 6).map(([sym, n]) => {
                  const c = mine.get(sym)!;
                  return (
                    <button key={sym} type="button" onClick={() => navigate(`/company/${c.id}`)} className="chip bg-black/5 text-slate-700 hover:bg-black/10 dark:bg-white/10 dark:text-slate-200" data-testid={`since-${c.id}`}>
                      {c.symbol} <strong className="tabular-nums">{n}</strong>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function MoverRow({ m }: { m: Mover }) {
  const { state } = useApp();
  const mine = state.companies.find((c) => c.symbol.toUpperCase() === m.symbol);
  const up = m.changePct >= 0;
  const body = (
    <>
      {/* The name may be long ("Crompton Greaves Consumer Electricals"): it truncates on its own line and the
          figures never shrink, so a row can never be wider than its card, whatever the screen. */}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium" title={NAMES.get(m.symbol) ?? m.symbol}>
          {NAMES.get(m.symbol) ?? m.symbol}
        </span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{m.symbol}</span>
      </span>
      <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{formatInr(m.price)}</span>
      <span className={`w-16 shrink-0 text-right font-semibold tabular-nums ${up ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>{formatSignedPct(m.changePct / 100)}</span>
    </>
  );
  return (
    <li>
      {mine ? (
        <button type="button" onClick={() => navigate(`/company/${mine.id}`)} className="flex w-full min-w-0 items-center gap-2 py-1.5 text-left text-sm hover:underline" data-testid={`mover-${m.symbol}`}>
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 items-center gap-2 py-1.5 text-sm" data-testid={`mover-${m.symbol}`}>
          {body}
        </div>
      )}
    </li>
  );
}

/** Day movers from the delayed price snapshot: first among the companies you follow, then across the NIFTY 500. */
export function MarketMovers() {
  const { state, prices, actions, now } = useApp();
  const mine = useMemo(() => topMovers(prices, actions, state.companies.map((c) => c.symbol), now, 3), [prices, actions, state.companies, now]);
  const market = useMemo(() => topMovers(prices, actions, NIFTY500.map(([s]) => s), now, 5), [prices, actions, now]);
  if (!prices || (!market.gainers.length && !market.losers.length)) return null;
  const asOf = prices.marketTime ?? prices.generatedAt;
  const hasMine = mine.gainers.length + mine.losers.length > 0;
  const hasFollowed = state.companies.some((c) => changeFor(prices, c.symbol));

  const Col = ({ title, icon, list, testid }: { title: string; icon: 'up' | 'down'; list: Mover[]; testid: string }) => (
    // min-w-0: a grid item otherwise refuses to be narrower than its widest content and stretches the whole page.
    <div className="card min-w-0" data-testid={testid}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon === 'up' ? <TrendingUp size={15} className="text-gain dark:text-green-400" aria-hidden="true" /> : <TrendingDown size={15} className="text-loss dark:text-red-300" aria-hidden="true" />}
        {title}
      </h3>
      {list.length ? <ul className="mt-1 divide-y divide-slate-200 dark:divide-line-dark">{list.map((m) => <MoverRow key={m.symbol} m={m} />)}</ul> : <p className="muted mt-1">None today.</p>}
    </div>
  );

  return (
    <section aria-label="Market movers" data-testid="movers">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="section-title !mb-0">Movers</h2>
        <span className="muted text-xs">Delayed prices, change since the previous close &middot; {timeAgo(asOf, now)}</span>
      </div>
      {hasFollowed && hasMine && (
        <>
          <p className="muted mb-2 text-xs font-medium uppercase tracking-wide">Among your companies</p>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <Col title="Up" icon="up" list={mine.gainers} testid="movers-mine-up" />
            <Col title="Down" icon="down" list={mine.losers} testid="movers-mine-down" />
          </div>
        </>
      )}
      <p className="muted mb-2 text-xs font-medium uppercase tracking-wide">NIFTY 500</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Col title="Top gainers" icon="up" list={market.gainers} testid="movers-market-up" />
        <Col title="Top losers" icon="down" list={market.losers} testid="movers-market-down" />
      </div>
      <p className="muted mt-2 text-xs">Companies with a recent split or bonus are left out, because their price change can be mechanical. Not advice.</p>
    </section>
  );
}
