import { useCallback, useMemo, useState } from 'react';
import { useApp } from '../hooks/useApp';
import { CompanyRow, EmptyState } from '../components/Common';
import { ImportModal } from '../components/ImportModal';
import { HoldingFormModal } from '../components/Forms';
import { Flame, Plus, ShieldCheck, TrendingDown, TrendingUp } from '../components/icons';
import { AllocationDonut, InvestedChart, MilestoneCard, MonthlyChart } from '../components/charts/PortfolioCharts';
import { portfolioTotals } from '../services/portfolio';
import { buildTimeline, formatInrWhole, formatSignedInr, formatSignedPct, costChangesOf, investingStreak, monthlyContributions, monthsInvesting, purchasesOf } from '../services/networth';
import { pricesAreStale, valuePortfolio } from '../services/prices';
import { formatDateTime } from '../utils/format';
import type { Company } from '../types';
import { companyFromListing } from '../services/store';
import { newId } from '../utils/id';

// Original lines, deliberately free of promises or advice.
const ENCOURAGEMENT = [
  'Every purchase is a promise to your future self.',
  'Wealth is built in ordinary months, not extraordinary days.',
  'Small, steady steps beat big, rare leaps.',
  'Patience is a position too.',
  'Progress, not perfection. Keep going.',
  'Discipline today buys you options tomorrow.',
  'You are ahead of everyone still waiting for the perfect moment.',
  'Your future self is quietly saying thank you.',
  'Build slowly. Build surely. Keep showing up.',
  'The best time to start was earlier. The next best is the next purchase.',
];

/** Purchases and what you have invested, as a story of progress. The watchlist lives on the Discover page. */
export function PortfolioPage() {
  const { state, dispatch, events, now, prices } = useApp();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const owned = state.companies.filter((c) => c.status === 'OWNED');
  const totals = portfolioTotals(state.companies);
  const valuation = useMemo(() => valuePortfolio(state.companies, prices), [state.companies, prices]);
  const hasPrices = valuation.priced > 0;
  const stale = pricesAreStale(prices, now);
  const valueOf = useCallback((c: Company) => valuation.holdings.get(c.symbol.toUpperCase())?.value ?? 0, [valuation]);
  const purchases = useMemo(() => purchasesOf(state.companies), [state.companies]);
  const costChanges = useMemo(() => costChangesOf(state.companies), [state.companies]);
  const timeline = useMemo(() => buildTimeline(costChanges, now), [costChanges, now]);
  const months = useMemo(() => monthlyContributions(purchases, now, 12), [purchases, now]);
  const streak = useMemo(() => investingStreak(purchases, now), [purchases, now]);
  const since = monthsInvesting(timeline.firstAt, now);
  const line = ENCOURAGEMENT[Math.floor(now / 86400000) % ENCOURAGEMENT.length];
  const hasHoldings = totals.holdings > 0 && totals.totalInvested > 0;
  const stats = (symbol: string) => {
    const list = events.filter((e) => e.symbols.includes(symbol));
    return { n: list.length, c: list.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length };
  };

  function saveHolding(v: { symbol: string; name: string; tx: { date: string; quantity: number; price: number } }) {
    const existing = state.companies.find((c) => c.symbol.toUpperCase() === v.symbol.toUpperCase());
    if (existing) {
      if (existing.status !== 'OWNED') dispatch({ type: 'company/setStatus', id: existing.id, status: 'OWNED' });
      dispatch({ type: 'tx/add', companyId: existing.id, tx: v.tx });
      return;
    }
    dispatch({ type: 'company/add', company: { ...companyFromListing(v.symbol, v.name, 'OWNED'), transactions: [{ ...v.tx, id: newId('tx') }] } });
  }

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Portfolio</h1>
        <span className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={() => setImporting(true)} data-testid="import-open">
            Import CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)} data-testid="add-company">
            <Plus size={16} /> Add holding
          </button>
        </span>
      </header>

      {importNote && (
        <div role="status" data-testid="import-note" className="rounded-xl border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900 dark:border-green-800 dark:bg-green-950/40 dark:text-green-100">
          {importNote}
        </div>
      )}

      {/* Hero: net worth at the latest delayed prices, then the encouragement. */}
      <section className="card" aria-label="Net worth">
        <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{hasHoldings ? (hasPrices ? 'Your net worth' : 'You have put') : 'Your investing story'}</p>
        {hasHoldings ? (
          <>
            <p className="mt-1 font-sans text-5xl font-bold leading-none tracking-tight sm:text-6xl" style={{ fontFeatureSettings: '"tnum" 0' }} data-testid="net-worth">
              {formatInrWhole(hasPrices ? valuation.currentValue : totals.totalInvested)}
            </p>
            {hasPrices ? (
              <>
                <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base">
                  <span className={`inline-flex items-center gap-1 font-semibold ${valuation.gain >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`} data-testid="total-gain">
                    {valuation.gain >= 0 ? <TrendingUp size={16} /> : <TrendingDown size={16} />}
                    {formatSignedInr(valuation.gain)}
                    {valuation.gainPct !== null && <> ({formatSignedPct(valuation.gainPct)})</>}
                  </span>
                  <span className="muted">on {formatInrWhole(valuation.invested)} invested</span>
                </p>
                {valuation.dayChange !== null && (
                  <p className="mt-1 text-sm">
                    <span className="muted">Today </span>
                    <span className={`font-medium ${valuation.dayChange >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>
                      {valuation.dayChange >= 0 ? '\u25B2' : '\u25BC'} {formatSignedInr(valuation.dayChange)}
                      {valuation.dayChangePct !== null && <> ({formatSignedPct(valuation.dayChangePct)})</>}
                    </span>
                  </p>
                )}
                <p className="muted mt-2 text-xs" data-testid="prices-asof">
                  Prices as of {formatDateTime(valuation.asOf)} (delayed, from a scheduled snapshot){stale ? ' - these are older than the last market close, so they may be out of date' : ''}.
                  {valuation.unpriced > 0 && <> {valuation.unpriced} holding{valuation.unpriced === 1 ? ' has' : 's have'} no price and {valuation.unpriced === 1 ? 'is' : 'are'} counted at cost.</>}
                </p>
              </>
            ) : (
              <p className="muted mt-2 text-sm">
                Current prices are not available right now, so this is what you have invested across <strong>{totals.holdings}</strong> {totals.holdings === 1 ? 'company' : 'companies'}.
              </p>
            )}
            {totals.proceeds > 0 && (
              <p className="mt-2 text-sm" data-testid="realized-total">
                <span className="muted">Realized from sales </span>
                <span className={`font-medium ${totals.realized >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>{formatSignedInr(totals.realized)}</span>
                <span className="muted"> on {formatInrWhole(totals.proceeds)} received, against the cost of the oldest shares, before charges and tax.</span>
              </p>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {since >= 1 && (
                <span className="chip inline-flex items-center gap-1 bg-navy-50 text-navy-800 dark:bg-white/10 dark:text-navy-100">
                  Investing for {since} {since === 1 ? 'month' : 'months'}
                </span>
              )}
              {streak >= 2 && (
                <span className="chip inline-flex items-center gap-1 bg-brass/15 text-brass dark:bg-brass/25 dark:text-amber-200">
                  <Flame size={12} /> {streak}-month streak
                </span>
              )}
              <span className="chip inline-flex items-center gap-1 bg-navy-50 text-navy-800 dark:bg-white/10 dark:text-navy-100">
                {totals.holdings} {totals.holdings === 1 ? 'company' : 'companies'} &middot; {purchases.length} {purchases.length === 1 ? 'purchase' : 'purchases'}
              </span>
            </div>
          </>
        ) : (
          <>
            {totals.closed > 0 ? (
              <>
                <p className="mt-1 font-display text-3xl font-semibold leading-tight sm:text-4xl">You have sold everything.</p>
                <p className="mt-2 text-sm" data-testid="realized-total">
                  <span className="muted">Realized from sales </span>
                  <span className={`font-medium ${totals.realized >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>{formatSignedInr(totals.realized)}</span>
                  <span className="muted"> on {formatInrWhole(totals.proceeds)} received. Add a purchase to start a new holding.</span>
                </p>
              </>
            ) : (
              <>
                <p className="mt-1 font-display text-3xl font-semibold leading-tight sm:text-4xl">It starts with one purchase.</p>
                <p className="muted mt-2 max-w-md">Add what you own and watch your progress take shape: your net worth, your monthly rhythm, milestones to aim for.</p>
              </>
            )}
          </>
        )}
        <p className="mt-4 border-l-4 border-navy-700 pl-3 font-display text-lg italic dark:border-navy-400">{line}</p>
      </section>

      {hasHoldings ? (
        <>
          <MilestoneCard total={hasPrices ? valuation.currentValue : totals.totalInvested} />
          <InvestedChart points={timeline.points} now={now} undated={timeline.undated} />
          <MonthlyChart months={months} />
          <AllocationDonut companies={state.companies} valueOf={hasPrices ? valueOf : undefined} basis={hasPrices ? 'current value' : 'amount invested'} />
        </>
      ) : null}

      <p className="muted flex items-start gap-1.5">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" />
        Net worth is your share count times the latest delayed price from a free public source, refreshed by a scheduled job (not live, not for trading). The growth and monthly charts show the amounts you invested. Stock splits and bonus issues are not adjusted: if your share count changed, update your purchase. Everything you enter stays in this browser.
      </p>

      <section aria-label="Holdings">
        <h2 className="section-title">Holdings</h2>
        {owned.length ? (
          <div className="space-y-2">
            {owned.map((c) => (
              <CompanyRow key={c.id} company={c} value={valuation.holdings.get(c.symbol.toUpperCase())} newsCount={stats(c.symbol).n} criticalCount={stats(c.symbol).c} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="No holdings yet"
            actions={
              <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
                Add your first holding
              </button>
            }
          >
            Record what you bought, how many and at what price. Companies you only want news about belong on the watchlist in Discover.
          </EmptyState>
        )}
      </section>

      {adding && <HoldingFormModal existing={state.companies} onSave={saveHolding} onClose={() => setAdding(false)} />}
      {importing && (
        <ImportModal
          existing={state.companies}
          onClose={() => setImporting(false)}
          onImport={(plan) => {
            dispatch({ type: 'portfolio/import', plan });
            setImportNote(
              `Imported ${plan.added} ${plan.added === 1 ? 'record' : 'records'} across ${plan.companies.length} ${plan.companies.length === 1 ? 'company' : 'companies'}${plan.newCompanies ? ` (${plan.newCompanies} new)` : ''}${plan.duplicates ? `; ${plan.duplicates} already recorded were skipped` : ''}${plan.replaced ? `; ${plan.replaced} earlier records were replaced` : ''}.`
            );
          }}
        />
      )}
    </div>
  );
}
