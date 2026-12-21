import { useState } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { CompanyRow, EmptyState, Figure } from '../components/Common';
import { CompanyFormModal } from '../components/Forms';
import { Plus, ShieldCheck } from '../components/icons';
import { portfolioTotals } from '../services/portfolio';
import { formatInr, formatNumber } from '../utils/format';

export function PortfolioPage() {
  const { state, dispatch, events } = useApp();
  const [adding, setAdding] = useState(false);
  const owned = state.companies.filter((c) => c.status === 'OWNED');
  const watch = state.companies.filter((c) => c.status === 'WATCHLIST');
  const totals = portfolioTotals(state.companies);
  const stats = (symbol: string) => {
    const list = events.filter((e) => e.symbols.includes(symbol));
    return { n: list.length, c: list.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length };
  };

  return (
    <div className="space-y-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Portfolio &amp; watchlist</h1>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)} data-testid="add-company">
          <Plus size={16} /> Add company
        </button>
      </header>

      <section className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-l-4 border-navy-700 pl-4 text-base dark:border-navy-400" aria-label="Totals">
        <Figure value={totals.holdings} label={totals.holdings === 1 ? 'holding' : 'holdings'} />
        <Figure value={formatNumber(totals.totalShares)} label="shares" />
        <Figure value={formatInr(totals.totalInvested)} label="invested" />
      </section>
      <p className="muted flex items-start gap-1.5">
        <ShieldCheck size={16} className="mt-0.5 shrink-0" />
        Totals are your own purchase cost (quantity &times; price you entered). They are not market values: StockBrief shows no live prices because none are available from a verified, permitted free source. Everything stays in this browser.
      </p>

      <section aria-label="Owned">
        <h2 className="section-title">Owned</h2>
        {owned.length ? (
          <div className="space-y-2">
            {owned.map((c) => (
              <CompanyRow key={c.id} company={c} newsCount={stats(c.symbol).n} criticalCount={stats(c.symbol).c} />
            ))}
          </div>
        ) : (
          <EmptyState title="Nothing marked as owned">Open a company and choose "Mark as owned" to record purchases.</EmptyState>
        )}
      </section>

      <section aria-label="Watchlist">
        <h2 className="section-title">Watchlist</h2>
        {watch.length ? (
          <div className="space-y-2">
            {watch.map((c) => (
              <CompanyRow key={c.id} company={c} newsCount={stats(c.symbol).n} criticalCount={stats(c.symbol).c} />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Your watchlist is empty"
            actions={
              <button type="button" className="btn btn-primary" onClick={() => navigate('/discover')}>
                Find companies to follow
              </button>
            }
          />
        )}
      </section>

      {adding && (
        <CompanyFormModal
          existing={state.companies}
          onSave={(c) => dispatch({ type: 'company/add', company: c })}
          onClose={() => setAdding(false)}
        />
      )}
    </div>
  );
}
