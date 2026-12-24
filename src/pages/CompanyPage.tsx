import { useMemo, useState } from 'react';
import type { SavedStory } from '../types';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { EventCard } from '../components/EventCard';
import { ActionNotice, EmptyState, PriceLine } from '../components/Common';
import { TransactionFormModal } from '../components/Forms';
import { ConfirmModal } from '../components/Modal';
import { CompanyLogo } from '../components/CompanyLogo';
import { ArrowLeft, Bookmark, ExternalLink, Pencil, Plus, Trash2 } from '../components/icons';
import { calcPosition, checkSale } from '../services/portfolio';
import { formatSignedInr, formatSignedPct } from '../services/networth';
import { valuePortfolio } from '../services/prices';
import { filterEvents, DEFAULT_FILTERS } from '../news/filters';
import { formatDateTime, formatInr, formatNumber, timeAgo } from '../utils/format';

type View = 'all' | 'important' | 'positive' | 'negative' | 'official' | 'industry' | 'saved';
const VIEWS: Array<[View, string]> = [
  ['all', 'Timeline'],
  ['important', 'Important'],
  ['positive', 'Positive'],
  ['negative', 'Negative'],
  ['official', 'Official'],
  ['industry', 'Industry'],
  ['saved', 'Saved'],
];

export function CompanyPage({ id }: { id: string }) {
  const { state, dispatch, events, isSaved, isRead, now, prices, cache } = useApp();
  const company = state.companies.find((c) => c.id === id);
  const [view, setView] = useState<View>('all');
  const [removing, setRemoving] = useState(false);
  const [txModal, setTxModal] = useState<{ id?: string; side?: 'BUY' | 'SELL' } | null>(null);

  const searchedAt = company ? cache.companyAsOf?.[company.symbol.toUpperCase()] : undefined;

  const windowed = useMemo(
    () =>
      company
        ? filterEvents(events, { ...DEFAULT_FILTERS, window: '48h', symbol: company.symbol }, { now, isSaved, isRead })
        : [],
    [events, company, now, isSaved, isRead]
  );

  if (!company) {
    return (
      <EmptyState
        title="Company not found"
        actions={
          <button type="button" className="btn btn-primary" onClick={() => navigate('/discover')}>
            Back to Discover
          </button>
        }
      >
        It may have been removed.
      </EmptyState>
    );
  }

  const direct = windowed.filter((e) => e.symbols.includes(company.symbol));
  const industry = windowed.filter((e) => !e.symbols.includes(company.symbol));
  const lists: Record<View, typeof windowed> = {
    all: direct,
    important: direct.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH'),
    positive: direct.filter((e) => e.sentiment === 'POSITIVE'),
    negative: direct.filter((e) => e.sentiment === 'NEGATIVE'),
    official: direct.filter((e) => e.hasOfficial),
    industry,
    saved: windowed.filter((e) => isSaved(e)),
  };

  // Saved snapshots that are no longer in the news cache.
  const liveIds = new Set(events.flatMap((e) => e.items.map((i) => i.id)));
  const orphanSaved: Array<[string, SavedStory]> = Object.entries(state.saved).filter(
    ([, s]) => s.symbols.includes(company.symbol) && !s.itemIds.some((i) => liveIds.has(i))
  );

  const pos = calcPosition(company.transactions);
  const valueNow = valuePortfolio([company], prices).holdings.get(company.symbol.toUpperCase());
  const owned = company.status === 'OWNED';
  const patch = (p: Partial<typeof company>) => dispatch({ type: 'company/update', id: company.id, patch: p });
  const txToEdit = txModal?.id ? company.transactions.find((t) => t.id === txModal.id) : undefined;

  return (
    <div className="space-y-4">
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(owned ? '/portfolio' : '/discover')}>
        <ArrowLeft size={14} /> {owned ? 'Portfolio' : 'Watchlist'}
      </button>

      <header className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <CompanyLogo company={company} size={52} />
            <div>
              <h1 className="text-2xl font-bold leading-tight" data-testid="company-title">
                {company.name}
              </h1>
              <p className="muted flex items-center gap-2">
                <span>
                  {company.exchange}: {company.symbol}
                </span>
                <span className={`chip ${owned ? 'bg-navy-700 text-white dark:bg-navy-500' : 'bg-black/5 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}>{owned ? 'Owned' : 'Watching'}</span>
              </p>
              <p className="mt-1" data-testid="company-price">
                {prices?.quotes[company.symbol.toUpperCase()] ? (
                  <>
                    <PriceLine symbol={company.symbol} size="lg" />
                    <span className="muted ml-2 text-xs">delayed &middot; {formatDateTime(prices.marketTime ?? prices.generatedAt)}</span>
                  </>
                ) : prices ? (
                  <span className="muted text-xs">No delayed price for this company (only NSE companies in the NIFTY 500 are priced).</span>
                ) : null}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'company/setStatus', id: company.id, status: owned ? 'WATCHLIST' : 'OWNED' })}>
              {owned ? 'Move to watchlist' : 'Add to portfolio'}
            </button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setRemoving(true)}>
              <Trash2 size={14} /> Remove
            </button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-xs">
          <a className="link inline-flex items-center gap-1" href={`https://www.nseindia.com/get-quotes/equity?symbol=${encodeURIComponent(company.symbol)}`} target="_blank" rel="noopener noreferrer">
            Open on NSE (filings &amp; prices) <ExternalLink size={12} />
          </a>
          <a className="link inline-flex items-center gap-1" href="https://www.bseindia.com/corporates/ann.html" target="_blank" rel="noopener noreferrer">
            BSE announcements <ExternalLink size={12} />
          </a>
        </div>
      </header>

      <ActionNotice company={company} />

      {owned && (
        <section className="card" aria-label="Your position">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">{company.transactions.some((t) => t.side === 'SELL') ? 'Your purchases and sales' : 'Your purchases'}</h2>
            <span className="flex flex-wrap justify-end gap-2">
              {pos.quantity > 0 && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTxModal({ side: 'SELL' })} data-testid="add-sale">
                  Record a sale
                </button>
              )}
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setTxModal({ side: 'BUY' })} data-testid="add-purchase">
                <Plus size={14} /> Add purchase
              </button>
            </span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-lg font-bold tabular-nums" data-testid="pos-qty">
                {formatNumber(pos.quantity)}
              </div>
              <div className="text-xs text-slate-500">Shares</div>
            </div>
            <div>
              <div className="text-lg font-bold tabular-nums" data-testid="pos-avg">
                {formatInr(pos.averagePrice)}
              </div>
              <div className="text-xs text-slate-500">Avg. price</div>
            </div>
            <div>
              <div className="text-lg font-bold tabular-nums" data-testid="pos-invested">
                {formatInr(pos.invested)}
              </div>
              <div className="text-xs text-slate-500">Invested</div>
            </div>
          </div>
          {valueNow && valueNow.price !== null ? (
            <p className="mt-3 text-sm" data-testid="pos-value">
              At <strong>{formatInr(valueNow.price)}</strong> a share your holding is worth <strong>{formatInr(valueNow.value)}</strong>{' '}
              <span className={`font-medium ${valueNow.gain >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>
                ({valueNow.gain >= 0 ? '\u25B2' : '\u25BC'} {formatSignedInr(valueNow.gain)}
                {valueNow.gainPct !== null && <>, {formatSignedPct(valueNow.gainPct)}</>})
              </span>
              <span className="muted"> &middot; prices as of {formatDateTime(prices?.marketTime ?? prices?.generatedAt)}</span>
            </p>
          ) : (
            pos.quantity > 0 && <p className="muted mt-3 text-sm">No current price is available for this company, so it is counted at what you paid.</p>
          )}
          {pos.soldQuantity > 0 && (
            <p className="mt-3 text-sm" data-testid="pos-realized">
              Sold <strong>{formatNumber(pos.soldQuantity)}</strong> {pos.soldQuantity === 1 ? 'share' : 'shares'} for <strong>{formatInr(pos.proceeds)}</strong>:{' '}
              <span className={`font-medium ${pos.realized >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>realized {formatSignedInr(pos.realized)}</span>
              <span className="muted"> (against the cost of the oldest shares, before charges and tax)</span>
            </p>
          )}
          {pos.oversold > 0 && (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400" data-testid="pos-oversold">
              Your sales add up to {formatNumber(pos.oversold)} more {pos.oversold === 1 ? 'share' : 'shares'} than your recorded purchases. Add the missing purchase, or fix a sale, so the numbers are right.
            </p>
          )}
          {company.transactions.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-200 text-sm dark:divide-line-dark">
              {company.transactions.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    {t.side === 'SELL' && <span className="chip mr-2 bg-black/5 text-slate-700 dark:bg-white/10 dark:text-slate-200">Sold</span>}
                    {formatNumber(t.quantity)} &times; {formatInr(t.price)}
                    {t.date && <span className="muted"> &middot; {t.date}</span>}
                    {t.isSample && <span className="chip ml-2 border border-dashed border-purple-500 text-purple-800 dark:text-purple-200">Sample</span>}
                  </span>
                  <span className="flex gap-1">
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={t.side === 'SELL' ? 'Edit sale' : 'Edit purchase'} onClick={() => setTxModal({ id: t.id, side: t.side })}>
                      <Pencil size={14} />
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" aria-label={t.side === 'SELL' ? 'Delete sale' : 'Delete purchase'} onClick={() => dispatch({ type: 'tx/remove', companyId: company.id, txId: t.id })}>
                      <Trash2 size={14} />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="muted mt-2">
            Shares, average price and invested amount come from the purchases you entered (weighted average). The current value above uses a delayed price from a scheduled snapshot: it is not live and not for trading.
            {company.transactions.some((t) => t.isSample) && ' The SAMPLE purchase shipped with the app is editable and is not a brokerage position.'}
          </p>
        </section>
      )}

      <section className="card space-y-3" aria-label="Thesis and notes">
        <h2 className="font-semibold">Investment thesis</h2>
        <div>
          <label className="label" htmlFor="thesis">
            Why do you own or follow this company?
          </label>
          <textarea id="thesis" className="input min-h-24" value={company.thesis} onChange={(e) => patch({ thesis: e.target.value })} placeholder="Why you follow this company." />
        </div>
        <div>
          <label className="label" htmlFor="horizon">
            Investment horizon
          </label>
          <input id="horizon" className="input" value={company.horizon} onChange={(e) => patch({ horizon: e.target.value })} placeholder="e.g. 3-5 years" />
        </div>
        <div>
          <label className="label" htmlFor="notes">
            Personal notes
          </label>
          <textarea id="notes" className="input min-h-20" value={company.notes} onChange={(e) => patch({ notes: e.target.value })} placeholder="Anything you want to remember." />
        </div>
        <p className="muted">Saved automatically in this browser only.</p>
      </section>

      <section aria-label="Company news">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">News</h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">Last 48 hours</span>
        </div>
        <p className="muted mb-2" data-testid="news-asof">
          {searchedAt
            ? `Company news last collected ${timeAgo(searchedAt, now)} (${formatDateTime(searchedAt)}). It refreshes in rotation, so a company's news is usually under a day old and at most about two days.`
            : 'No dedicated company search has been collected for this company yet. The scheduled run searches NIFTY 500 companies in rotation, so this one is picked up within about a day; companies outside NIFTY 500 only show market-feed mentions.'}
        </p>
        <div role="tablist" aria-label="News view" className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
          {VIEWS.map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`btn btn-sm whitespace-nowrap ${view === v ? 'btn-primary' : 'btn-ghost'}`}
            >
              {label} ({lists[v].length})
            </button>
          ))}
        </div>

        {lists[view].length === 0 && !(view === 'saved' && orphanSaved.length) ? (
          <EmptyState title="Nothing here for this period">
            {events.length === 0
              ? 'No news has been collected yet. Use Refresh news on the Home screen.'
              : searchedAt
                ? 'No story about this company from your chosen publishers in the last 48 hours. Quiet is normal for smaller companies.'
                : 'No story about this company in the collected news yet. Try the other view.'}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {lists[view].map((e) => (
              <EventCard key={e.id} event={e} />
            ))}
          </div>
        )}

        {view === 'saved' && orphanSaved.length > 0 && (
          <div className="mt-3 space-y-2">
            <p className="muted">Saved earlier (no longer in the current news window):</p>
            {orphanSaved.map(([key, s]) => (
              <div key={key} className="card flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-sm font-semibold">
                    <Bookmark size={14} /> {s.headline}
                  </div>
                  <div className="muted">
                    {s.sourceName} &middot; {timeAgo(s.publishedAt, now)}
                    {s.demo && ' · DEMO'}
                  </div>
                  {s.url && (
                    <a className="text-sm text-navy-700 underline dark:text-navy-200" href={s.url} target="_blank" rel="noopener noreferrer">
                      Open original
                    </a>
                  )}
                </div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => dispatch({ type: 'story/toggleSaved', eventId: key, story: s })}>
                  Unsave
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {txModal && (
        <TransactionFormModal
          initial={txToEdit ? { date: txToEdit.date, quantity: txToEdit.quantity, price: txToEdit.price } : undefined}
          side={txToEdit ? (txToEdit.side ?? 'BUY') : (txModal.side ?? 'BUY')}
          check={(txToEdit?.side ?? txModal.side) === 'SELL' ? (v) => checkSale(company.transactions, v, txToEdit?.id) : undefined}
          onSave={(v) =>
            txToEdit
              ? dispatch({ type: 'tx/update', companyId: company.id, txId: txToEdit.id, patch: { ...v, side: v.side } })
              : dispatch({ type: 'tx/add', companyId: company.id, tx: v })
          }
          onClose={() => setTxModal(null)}
        />
      )}
      {removing && (
        <ConfirmModal
          title={`Remove ${company.symbol}?`}
          message="This deletes the company, its purchases, thesis and notes from this browser. You can restore the default watchlist later from Settings. Saved stories are kept."
          confirmLabel="Remove company"
          onConfirm={() => {
            dispatch({ type: 'company/remove', id: company.id });
            navigate(owned ? '/portfolio' : '/discover');
          }}
          onClose={() => setRemoving(false)}
        />
      )}
    </div>
  );
}
