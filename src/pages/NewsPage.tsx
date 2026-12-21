import { useMemo, useState } from 'react';
import type { EventCategory, Importance, Relevance, Sentiment, TimeWindow } from '../types';
import { EVENT_CATEGORIES, IMPORTANCE_LEVELS, SENTIMENTS } from '../types';
import { useApp } from '../hooks/useApp';
import { EventCard } from '../components/EventCard';
import { StatusBanner } from '../components/StatusBanner';
import { EmptyState } from '../components/Common';
import { Search } from '../components/icons';
import { countActiveFilters, DEFAULT_FILTERS, filterEvents } from '../news/filters';
import type { EventFilters } from '../news/filters';

export function NewsPage() {
  const { state, events, isSaved, isRead, now } = useApp();
  const [f, setF] = useState<EventFilters>(DEFAULT_FILTERS);
  const set = (p: Partial<EventFilters>) => setF((prev) => ({ ...prev, ...p }));

  const sources = useMemo(() => [...new Set(events.flatMap((e) => e.sourceNames))].sort(), [events]);
  const filtered = useMemo(() => filterEvents(events, f, { now, isSaved, isRead }), [events, f, now, isSaved, isRead]);
  const active = countActiveFilters(f);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">News</h1>
      <StatusBanner />

      <div className="card space-y-3">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search company, headline or keyword"
            className="input pl-9"
            placeholder="Search news"
            value={f.query}
            onChange={(e) => set({ query: e.target.value })}
          />
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div>
            <label className="label" htmlFor="f-window">
              Published
            </label>
            <select id="f-window" className="input" value={f.window} onChange={(e) => set({ window: e.target.value as TimeWindow })}>
              <option value="24h">Last 24 hours</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="all">All</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-company">
              Company
            </label>
            <select id="f-company" className="input" value={f.symbol} onChange={(e) => set({ symbol: e.target.value })}>
              <option value="ALL">All companies</option>
              {state.companies.map((c) => (
                <option key={c.id} value={c.symbol}>
                  {c.symbol}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-imp">
              Priority
            </label>
            <select id="f-imp" className="input" value={f.importance} onChange={(e) => set({ importance: e.target.value as Importance | 'ALL' })}>
              <option value="ALL">Any</option>
              {IMPORTANCE_LEVELS.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-sent">
              Sentiment
            </label>
            <select id="f-sent" className="input" value={f.sentiment} onChange={(e) => set({ sentiment: e.target.value as Sentiment | 'ALL' })}>
              <option value="ALL">Any</option>
              {SENTIMENTS.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-cat">
              Category
            </label>
            <select id="f-cat" className="input" value={f.category} onChange={(e) => set({ category: e.target.value as EventCategory | 'ALL' })}>
              <option value="ALL">Any</option>
              {EVENT_CATEGORIES.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-src">
              Source
            </label>
            <select id="f-src" className="input" value={f.source} onChange={(e) => set({ source: e.target.value })}>
              <option value="ALL">Any</option>
              {sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="f-rel">
              Relevance
            </label>
            <select id="f-rel" className="input" value={f.relevance} onChange={(e) => set({ relevance: e.target.value as Relevance | 'ALL' })}>
              <option value="ALL">All</option>
              <option value="direct">Company</option>
              <option value="industry">Sector</option>
            </select>
          </div>
          <div className="flex flex-col justify-end gap-1">
            <label className="flex min-h-6 items-center gap-2 text-sm">
              <input type="checkbox" checked={f.savedOnly} onChange={(e) => set({ savedOnly: e.target.checked })} /> Saved only
            </label>
            <label className="flex min-h-6 items-center gap-2 text-sm">
              <input type="checkbox" checked={f.unreadOnly} onChange={(e) => set({ unreadOnly: e.target.checked })} /> Unread only
            </label>
          </div>
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="muted" data-testid="result-count">
            {filtered.length} of {events.length} events
          </span>
          {(active > 0 || f.query) && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setF(DEFAULT_FILTERS)}>
              Clear filters{active ? ` (${active})` : ''}
            </button>
          )}
        </div>
      </div>

      {filtered.length ? (
        <div className="space-y-3">
          {filtered.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
        </div>
      ) : (
        <EmptyState title={events.length ? 'No stories match these filters' : 'No news collected yet'}>
          {events.length ? 'Loosen a filter or widen the date range.' : 'Use Refresh on the Home screen, or check News sources in Settings.'}
        </EmptyState>
      )}
    </div>
  );
}
