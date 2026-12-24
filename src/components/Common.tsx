import type { ReactNode } from 'react';
import type { Company } from '../types';
import type { HoldingValue } from '../services/prices';
import { formatSignedInr, formatSignedPct } from '../services/networth';
import { calcPosition } from '../services/portfolio';
import { formatInr, formatNumber, shortDate, timeAgo } from '../utils/format';
import { priceInfo } from '../services/movers';
import { adviceFor, describeAction, recentActions } from '../services/actions';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { ChevronRight, Flag, Newspaper } from './icons';
import { CompanyLogo } from './CompanyLogo';

export function EmptyState({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="card border-dashed text-center" data-testid="empty-state">
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <div className="muted mx-auto mt-1 max-w-md">{children}</div>}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Quiet inline figure: value in the text flow, no tile, no big number. */
export function Figure({ value, label, dot }: { value: number | string; label: string; dot?: 'gain' | 'loss' | 'brass' }) {
  const dotColor = dot === 'gain' ? 'bg-gain' : dot === 'loss' ? 'bg-loss' : dot === 'brass' ? 'bg-brass' : '';
  return (
    <span className="inline-flex items-baseline gap-1.5">
      {dot && <span className={`h-2 w-2 translate-y-[-1px] rounded-full ${dotColor}`} aria-hidden="true" />}
      <strong className="font-semibold tabular-nums">{value}</strong>
      <span className="text-slate-600 dark:text-slate-400">{label}</span>
    </span>
  );
}

/** Chip for the company's most recent split or bonus (last 90 days); nothing when there is none. */
export function ActionChip({ symbol }: { symbol: string }) {
  const { actions, now } = useApp();
  const a = recentActions(actions, symbol, now)[0];
  if (!a) return null;
  return (
    <span className="chip bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200" title="A split or bonus changes the price per share and the number of shares" data-testid={`action-chip-${symbol}`}>
      <Flag size={11} aria-hidden="true" /> {describeAction(a)} &middot; {shortDate(a.date)}
    </span>
  );
}

/**
 * The delayed price of a company and its change since the previous close. Nothing is shown when the price file has
 * no quote for it (a company outside the NIFTY 500, or prices not loaded). After a recent split or bonus the change
 * is left out, because it would be mechanical.
 */
export function PriceLine({ symbol, size = 'sm' }: { symbol: string; size?: 'sm' | 'lg' }) {
  const { prices, actions, now } = useApp();
  const info = priceInfo(prices, actions, symbol, now);
  if (!info) return null;
  const up = (info.changePct ?? 0) >= 0;
  const asOf = prices ? timeAgo(prices.marketTime ?? prices.generatedAt, now) : '';
  return (
    <span className={`inline-flex flex-wrap items-baseline gap-x-2 tabular-nums ${size === 'lg' ? 'text-base' : 'text-sm'}`} data-testid={`price-${symbol}`} title={`Delayed price, ${asOf}. Change is since the previous close.`}>
      <span className="font-semibold">{formatInr(info.price)}</span>
      {info.changePct !== null && (
        <span className={`text-xs font-medium ${up ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>
          {up ? '\u25B2' : '\u25BC'} {formatSignedPct(info.changePct / 100)}
        </span>
      )}
      {info.mechanical && <span className="muted text-xs">change not shown (split or bonus)</span>}
    </span>
  );
}

/** Explains a recent split or bonus and what to check in the user's purchases. */
export function ActionNotice({ company }: { company: Pick<Company, 'symbol' | 'transactions'> }) {
  const { actions, now } = useApp();
  const a = recentActions(actions, company.symbol, now)[0];
  if (!a) return null;
  return (
    <div className="card flex items-start gap-3 border-sky-200 bg-sky-50/70 dark:border-sky-900 dark:bg-sky-950/30" role="note" data-testid="action-notice">
      <Flag size={18} className="mt-0.5 shrink-0 text-sky-700 dark:text-sky-300" aria-hidden="true" />
      <p className="text-sm">{adviceFor(company, a)}</p>
    </div>
  );
}

/**
 * One company row used on the dashboard, Discover and Portfolio.
 * The prominent figure is MONEY (what you invested). News is a labelled,
 * secondary line, so a count of stories is never mistaken for shares held.
 */
export function CompanyRow({ company, newsCount, criticalCount, value }: { company: Company; newsCount?: number; criticalCount?: number; value?: HoldingValue }) {
  const p = calcPosition(company.transactions);
  const owned = company.status === 'OWNED';
  const sample = company.transactions.some((t) => t.isSample);
  const hasPosition = owned && p.quantity > 0;
  return (
    <button
      type="button"
      onClick={() => navigate(`/company/${company.id}`)}
      className="card grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-2 text-left transition-colors hover:border-navy-300 sm:grid-cols-[auto_1fr_auto_auto]"
      data-testid={`company-row-${company.id}`}
    >
      <CompanyLogo company={company} size={40} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-display text-base font-semibold">{company.name}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {company.exchange}: {company.symbol}
          </span>
          {!owned && <span className="chip bg-black/5 text-slate-600 dark:bg-white/10 dark:text-slate-300">Watching</span>}
          <ActionChip symbol={company.symbol} />
        </div>
        {owned && !hasPosition && p.soldQuantity > 0 && (
          <div className="muted mt-1" data-testid={`closed-${company.id}`}>
            <span className="chip mr-2 bg-black/5 text-slate-700 dark:bg-white/10 dark:text-slate-200">Sold out</span>
            Realized <span className={p.realized >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}>{formatSignedInr(p.realized)}</span>
          </div>
        )}
        {hasPosition && (
          <div className="muted mt-1">
            <div>
              {formatNumber(p.quantity)} {p.quantity === 1 ? 'share' : 'shares'} &middot; avg {formatInr(p.averagePrice)}
              {sample && <span className="chip ml-2 border border-dashed border-purple-500 text-purple-800 dark:text-purple-200">Sample</span>}
            </div>
            {value?.price != null && <div>Invested {formatInr(p.invested)}</div>}
          </div>
        )}
        {newsCount !== undefined && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400" data-testid={`company-news-${company.id}`}>
            <Newspaper size={13} className="shrink-0" />
            <span>{newsCount === 0 ? 'No news yet' : `${newsCount} news ${newsCount === 1 ? 'story' : 'stories'}`}</span>
            {criticalCount ? <span className="chip bg-red-50 text-loss dark:bg-red-950/50 dark:text-red-300">{criticalCount} high priority</span> : null}
          </div>
        )}
      </div>
      <ChevronRight size={18} className="shrink-0 text-slate-400 sm:order-last" />
      {!hasPosition && (
        <div className="col-span-2 col-start-2 sm:col-span-1 sm:col-start-auto sm:text-right" data-testid={`row-price-${company.id}`}>
          <PriceLine symbol={company.symbol} />
        </div>
      )}
      {hasPosition && (
        // Phones: money on its own line under the details. Wider screens: a right-aligned column.
        <div className="col-span-2 col-start-2 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 sm:col-span-1 sm:col-start-auto sm:block sm:text-right">
          {value && value.price !== null ? (
            <>
              <div className="text-lg font-semibold tabular-nums text-slate-900 sm:text-base dark:text-slate-100" data-testid={`value-${company.id}`}>
                {formatInr(value.value)}
              </div>
              <div className={`text-xs font-medium tabular-nums ${value.gain >= 0 ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>
                {value.gain >= 0 ? '\u25B2' : '\u25BC'} {formatSignedInr(value.gain)}
                {value.gainPct !== null && <> ({formatSignedPct(value.gainPct)})</>}
              </div>
            </>
          ) : (
            <>
              <div className="text-lg font-semibold tabular-nums text-slate-900 sm:text-base dark:text-slate-100">{formatInr(p.invested)}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400">{value ? 'invested, no price' : 'invested'}</div>
            </>
          )}
        </div>
      )}
    </button>
  );
}
