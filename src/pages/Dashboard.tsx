import { useMemo } from 'react';
import type { NewsEvent } from '../types';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { EventCard } from '../components/EventCard';
import { StatusBanner } from '../components/StatusBanner';
import { CompanyRow, EmptyState, Figure, WindowTabs } from '../components/Common';
import { CompanyLogo } from '../components/CompanyLogo';
import { RefreshCw } from '../components/icons';
import { formatDateTime, formatInr, formatLongDate, greeting, timeAgo } from '../utils/format';
import { inWindow } from '../news/filters';
import { buildBriefing } from '../news/briefing';
import { portfolioTotals } from '../services/portfolio';
import { valuePortfolio } from '../services/prices';
import { SNAPSHOT_REFRESH_HOURS } from '../news/sources';

const RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

export function Dashboard() {
  const { state, dispatch, events, now, cache, loading, refresh, freshness, prices, hiddenByPublisher } = useApp();
  const window_ = state.prefs.briefingWindow;
  const today = new Date(now);

  const inWin = useMemo(() => events.filter((e) => inWindow(e.publishedAt, window_, now)), [events, window_, now]);
  const direct = useMemo(() => inWin.filter((e) => e.relevance === 'direct'), [inWin]);
  const important = useMemo(
    () =>
      direct
        .filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH')
        .sort((a, b) => RANK[a.importance] - RANK[b.importance] || Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
        .slice(0, 5),
    [direct]
  );
  const briefing = useMemo(() => buildBriefing(inWin, state.companies, window_), [inWin, state.companies, window_]);

  const owned = state.companies.filter((c) => c.status === 'OWNED');
  const watch = state.companies.filter((c) => c.status === 'WATCHLIST');
  const totals = portfolioTotals(state.companies);
  const valuation = useMemo(() => valuePortfolio(state.companies, prices), [state.companies, prices]);

  const byCompany = (symbol: string): NewsEvent[] => events.filter((e) => e.symbols.includes(symbol));
  const hasAnyNews = events.length > 0;
  const needsAttention = (symbol: string) => direct.some((e) => e.symbols.includes(symbol) && (e.importance === 'CRITICAL' || e.importance === 'HIGH'));

  if (state.companies.length === 0) {
    return (
      <div className="space-y-5">
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {greeting(today)} {formatLongDate(today)}
        </p>
        <EmptyState
          title="You are not following any company yet"
          actions={
            <button type="button" className="btn btn-primary" onClick={() => navigate('/discover')} data-testid="find-companies">
              Find companies to follow
            </button>
          }
        >
          Follow companies from the NIFTY 500 and your daily briefing will show the news that matters for them.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {greeting(today)} {formatLongDate(today)}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" data-testid="last-refresh">
            Last successful refresh: {cache.lastSuccessAt ? `${formatDateTime(cache.lastSuccessAt)} (${timeAgo(cache.lastSuccessAt, now)})` : 'never'}
            {cache.dataAsOf && <>, data generated {formatDateTime(cache.dataAsOf)}</>}
          </p>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" data-testid="refresh-cadence">
            The news feed is rebuilt automatically every {SNAPSHOT_REFRESH_HOURS} hours. Refresh news loads the latest copy; it cannot be newer than that.
          </p>
          {state.prefs.publisherFilter && (
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400" data-testid="publisher-note">
              Showing {state.prefs.publishers.length} chosen {state.prefs.publishers.length === 1 ? 'publisher' : 'publishers'}
              {hiddenByPublisher > 0 && <>, {hiddenByPublisher} other {hiddenByPublisher === 1 ? 'story' : 'stories'} hidden</>}. <a className="underline" href="#/settings">Change</a>
            </p>
          )}
        </div>
        <button type="button" className="btn btn-primary shrink-0" onClick={() => void refresh(true)} disabled={loading} data-testid="refresh">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          {loading ? 'Refreshing' : 'Refresh news'}
        </button>
      </header>

      <StatusBanner />

      {/* Hero: the briefing, written out from today's real events. */}
      <section aria-label="Daily briefing" className="border-l-4 border-navy-700 pl-4 dark:border-navy-400">
        <h1 className="font-display text-[26px] font-semibold leading-tight sm:text-3xl" data-testid="briefing-headline">
          {hasAnyNews ? briefing.headline : 'No news has been collected yet.'}
        </h1>
        {briefing.lines.length > 0 && (
          <ul className="mt-2 space-y-1 text-[15px] text-slate-700 dark:text-slate-300">
            {briefing.lines.map((l, i) => (
              <li key={`${i}-${l}`}>{l}</li>
            ))}
          </ul>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm" data-testid="briefing">
          <Figure value={briefing.counts.total} label="relevant" />
          <Figure value={briefing.counts.high} label="high priority" dot="brass" />
          <Figure value={briefing.counts.positive} label="positive" dot="gain" />
          <Figure value={briefing.counts.negative} label="negative" dot="loss" />
        </div>
        <div className="mt-3">
          <WindowTabs value={window_} onChange={(w) => dispatch({ type: 'prefs/set', patch: { briefingWindow: w } })} options={['24h', '7d', '30d']} />
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Counts are de-duplicated events about companies you track, not articles. Sector-only stories are on the News page.
        </p>
      </section>

      {/* Company strip */}
      <nav aria-label="Your companies" className="-mx-4 overflow-x-auto px-4 pb-1">
        <ul className="flex gap-2">
          {state.companies.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => navigate(`/company/${c.id}`)}
                className="relative flex min-w-[84px] flex-col items-center gap-1.5 rounded-[10px] border border-rule bg-paper px-3 py-2.5 hover:border-navy-300 dark:border-line-dark dark:bg-card-dark"
                aria-label={`${c.name}${needsAttention(c.symbol) ? ', needs attention' : ''}`}
              >
                <CompanyLogo company={c} size={36} />
                <span className="text-xs font-medium">{c.symbol}</span>
                <span className="text-[11px] text-slate-500">{c.status === 'OWNED' ? 'Owned' : 'Watching'}</span>
                {needsAttention(c.symbol) && <span className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-loss" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {!hasAnyNews && (
        <EmptyState
          title={freshness === 'none' ? 'Fetch your first news' : 'No relevant news found'}
          actions={
            <>
              <button type="button" className="btn btn-primary" onClick={() => void refresh(true)} disabled={loading}>
                <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Fetch news now
              </button>
              {!state.prefs.demoMode && (
                <button type="button" className="btn btn-ghost" onClick={() => dispatch({ type: 'prefs/set', patch: { demoMode: true } })}>
                  Preview with labelled demo stories
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={() => navigate('/settings')}>
                See source status
              </button>
            </>
          }
        >
          {import.meta.env.DEV
            ? 'The dev server collects news from your computer (this can take about 20 seconds the first time). If it stays empty, open the source status to see which feeds failed and why.'
            : 'Run npm run fetch-news (or let the scheduled workflow run) to create the news file, then refresh. StockBrief never invents news; demo stories are fictional and always labelled.'}
        </EmptyState>
      )}

      {hasAnyNews && (
        <section aria-label="Important stories">
          <h2 className="section-title">
            <span>Important stories</span>
            <button type="button" className="link text-sm font-normal" onClick={() => navigate('/news')}>
              All news
            </button>
          </h2>
          {important.length ? (
            <div className="space-y-3">
              {important.map((e, i) => (
                <EventCard key={e.id} event={e} defaultOpen={i === 0} />
              ))}
            </div>
          ) : (
            <EmptyState title="Nothing high priority in this period">
              {briefing.counts.total ? 'There are relevant stories, but none rated high or critical. They are listed under each company below.' : 'No stories about your companies in this period. Try a longer time window.'}
            </EmptyState>
          )}
        </section>
      )}

      {hasAnyNews && (
        <section aria-label="Company news">
          <h2 className="section-title">
            <span>Company news</span>
          </h2>
          <div className="space-y-6">
            {state.companies.map((c) => {
              const list = byCompany(c.symbol).filter((e) => inWindow(e.publishedAt, window_, now)).slice(0, 3);
              if (!list.length) return null;
              return (
                <div key={c.id}>
                  <button type="button" className="mb-2 flex items-center gap-2 font-display text-base font-semibold hover:underline" onClick={() => navigate(`/company/${c.id}`)}>
                    <CompanyLogo company={c} size={24} />
                    {c.name}
                  </button>
                  <div className="space-y-3">
                    {list.map((e) => (
                      <EventCard key={e.id} event={e} />
                    ))}
                  </div>
                </div>
              );
            })}
            {!state.companies.some((c) => byCompany(c.symbol).some((e) => inWindow(e.publishedAt, window_, now))) && <p className="muted">No company-specific stories in this period.</p>}
          </div>
        </section>
      )}

      <section aria-label="My portfolio">
        <h2 className="section-title">
          <span>My portfolio</span>
          <button type="button" className="link text-sm font-normal" onClick={() => navigate('/portfolio')}>
            Manage
          </button>
        </h2>
        {owned.length ? (
          <div className="space-y-2">
            {owned.map((c) => {
              const list = byCompany(c.symbol);
              return <CompanyRow key={c.id} company={c} value={valuation.holdings.get(c.symbol.toUpperCase())} newsCount={list.length} criticalCount={list.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length} />;
            })}
            <p className="muted">
              {valuation.priced > 0 ? (
                <>
                  Net worth <strong>{formatInr(valuation.currentValue)}</strong> on {formatInr(totals.totalInvested)} invested across {totals.holdings} holding{totals.holdings === 1 ? '' : 's'}, at delayed prices as of {formatDateTime(valuation.asOf)}.
                </>
              ) : (
                <>
                  Total invested: <strong>{formatInr(totals.totalInvested)}</strong> across {totals.holdings} holding{totals.holdings === 1 ? '' : 's'}. Current prices are not available.
                </>
              )}
            </p>
          </div>
        ) : (
          <EmptyState title="No holdings yet">Add what you bought on the Portfolio page to track your invested amount.</EmptyState>
        )}
      </section>

      <section aria-label="Watchlist">
        <h2 className="section-title">
          <span>Watchlist</span>
          <button type="button" className="link text-sm font-normal" onClick={() => navigate('/discover')}>
            Manage
          </button>
        </h2>
        {watch.length ? (
          <div className="space-y-2">
            {watch.map((c) => {
              const list = byCompany(c.symbol);
              return <CompanyRow key={c.id} company={c} newsCount={list.length} criticalCount={list.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length} />;
            })}
          </div>
        ) : (
          <EmptyState title="Your watchlist is empty">Add companies you want news about on the Discover page.</EmptyState>
        )}
      </section>
    </div>
  );
}
