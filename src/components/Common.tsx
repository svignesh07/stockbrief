import type { ReactNode } from 'react';
import type { Company, TimeWindow } from '../types';
import { calcPosition } from '../services/portfolio';
import { formatInr, formatNumber } from '../utils/format';
import { navigate } from '../hooks/useRoute';
import { ChevronRight } from './icons';
import { CompanyLogo } from './CompanyLogo';

export function WindowTabs({ value, onChange, options = ['24h', '7d', '30d', 'all'] }: { value: TimeWindow; onChange: (w: TimeWindow) => void; options?: TimeWindow[] }) {
  const label: Record<TimeWindow, string> = { '24h': 'Last 24 hours', '7d': 'Last 7 days', '30d': 'Last 30 days', all: 'All news' };
  return (
    <div role="tablist" aria-label="Time window" className="inline-flex max-w-full overflow-x-auto rounded-lg border border-rule bg-paper p-0.5 dark:border-line-dark dark:bg-card-dark">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="tab"
          aria-selected={value === o}
          onClick={() => onChange(o)}
          className={`min-h-9 whitespace-nowrap rounded-md px-3 text-xs font-medium ${
            value === o ? 'bg-navy-700 text-white dark:bg-navy-500' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
          }`}
        >
          {label[o]}
        </button>
      ))}
    </div>
  );
}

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

/** One company row used on the dashboard and portfolio page. */
export function CompanyRow({ company, newsCount, criticalCount }: { company: Company; newsCount?: number; criticalCount?: number }) {
  const p = calcPosition(company.transactions);
  const owned = company.status === 'OWNED';
  const sample = company.transactions.some((t) => t.isSample);
  return (
    <button
      type="button"
      onClick={() => navigate(`/company/${company.id}`)}
      className="card flex w-full items-center gap-3 text-left transition-colors hover:border-navy-300"
      data-testid={`company-row-${company.id}`}
    >
      <CompanyLogo company={company} size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="font-display text-base font-semibold">{company.name}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {company.exchange}: {company.symbol}
          </span>
          <span className={`chip ${owned ? 'bg-navy-700 text-white dark:bg-navy-500' : 'bg-black/5 text-slate-600 dark:bg-white/10 dark:text-slate-300'}`}>
            {owned ? 'Owned' : 'Watching'}
          </span>
        </div>
        {owned && p.quantity > 0 && (
          <div className="muted mt-1">
            {formatNumber(p.quantity)} shares &middot; avg {formatInr(p.averagePrice)} &middot; invested {formatInr(p.invested)}
            {sample && <span className="chip ml-2 border border-dashed border-purple-500 text-purple-800 dark:text-purple-200">Sample</span>}
          </div>
        )}
      </div>
      {newsCount !== undefined && (
        <div className="shrink-0 text-right text-xs text-slate-500 dark:text-slate-400">
          <div className="text-base font-semibold text-slate-900 dark:text-slate-100">{newsCount}</div>
          {criticalCount ? <div className="font-medium text-loss dark:text-red-300">{criticalCount} high priority</div> : <div>stories</div>}
        </div>
      )}
      <ChevronRight size={18} className="shrink-0 text-slate-400" />
    </button>
  );
}
