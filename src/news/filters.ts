import type { EventCategory, Importance, NewsEvent, Relevance, Sentiment, TimeWindow } from '../types';
import { normalizeText } from '../utils/text';
import { WINDOW_MS } from '../utils/format';

export interface EventFilters {
  query: string;
  importance: Importance | 'ALL';
  sentiment: Sentiment | 'ALL';
  source: string | 'ALL';
  category: EventCategory | 'ALL';
  window: TimeWindow;
  symbol: string | 'ALL';
  relevance: Relevance | 'ALL';
  savedOnly: boolean;
  unreadOnly: boolean;
}

export const DEFAULT_FILTERS: EventFilters = {
  query: '',
  importance: 'ALL',
  sentiment: 'ALL',
  source: 'ALL',
  category: 'ALL',
  window: '48h',
  symbol: 'ALL',
  relevance: 'ALL',
  savedOnly: false,
  unreadOnly: false,
};

export function inWindow(iso: string, window: TimeWindow, now: number): boolean {
  if (window === 'all') return true;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  return now - t <= WINDOW_MS[window] && t - now < 24 * 3600 * 1000;
}

export function filterEvents(
  events: NewsEvent[],
  f: EventFilters,
  ctx: { now: number; isSaved?: (e: NewsEvent) => boolean; isRead?: (e: NewsEvent) => boolean }
): NewsEvent[] {
  const q = normalizeText(f.query);
  const terms = q ? q.split(' ') : [];
  return events.filter((e) => {
    if (!inWindow(e.publishedAt, f.window, ctx.now)) return false;
    if (f.importance !== 'ALL' && e.importance !== f.importance) return false;
    if (f.sentiment !== 'ALL' && e.sentiment !== f.sentiment) return false;
    if (f.category !== 'ALL' && e.category !== f.category) return false;
    if (f.relevance !== 'ALL' && e.relevance !== f.relevance) return false;
    if (f.source !== 'ALL' && !e.sourceNames.includes(f.source)) return false;
    if (f.symbol !== 'ALL' && !e.symbols.includes(f.symbol) && !e.industrySymbols.includes(f.symbol)) return false;
    if (f.savedOnly && ctx.isSaved && !ctx.isSaved(e)) return false;
    if (f.unreadOnly && ctx.isRead && ctx.isRead(e)) return false;
    if (terms.length) {
      const hay = normalizeText(
        [e.headline, e.summary, e.category, e.symbols.join(' '), e.sourceNames.join(' '), ...e.items.map((i) => i.headline)].join(' ')
      );
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

export function countActiveFilters(f: EventFilters): number {
  let n = 0;
  if (f.importance !== 'ALL') n++;
  if (f.sentiment !== 'ALL') n++;
  if (f.source !== 'ALL') n++;
  if (f.category !== 'ALL') n++;
  if (f.symbol !== 'ALL') n++;
  if (f.relevance !== 'ALL') n++;
  if (f.savedOnly) n++;
  if (f.unreadOnly) n++;
  if (f.window !== DEFAULT_FILTERS.window) n++;
  return n;
}
