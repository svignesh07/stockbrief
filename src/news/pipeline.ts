import type { Company, NewsEvent, NewsItem, RawNewsItem } from '../types';
import { classifyItem } from '../classification/rules';
import { groupIntoEvents } from '../deduplication/grouping';
import { companyTokens, matchCompanies } from '../services/relevance';
import { canonicalUrl, hashString } from '../utils/id';
import { normalizeHeadline } from '../utils/text';

export interface PipelineResult {
  events: NewsEvent[];
  stats: {
    received: number;
    duplicatesByUrl: number;
    irrelevant: number;
    invalid: number;
    items: number;
    events: number;
  };
}

export function itemId(raw: Pick<RawNewsItem, 'url' | 'headline' | 'sourceId'>): string {
  const key = raw.url ? canonicalUrl(raw.url) : `${raw.sourceId}|${normalizeHeadline(raw.headline)}`;
  return hashString(key);
}

/**
 * raw stories -> relevant, classified, de-duplicated events.
 * Stories that do not mention any tracked company (or its sector keywords) are dropped.
 */
export function processNews(raw: RawNewsItem[], companies: Company[]): PipelineResult {
  const seen = new Set<string>();
  const items: NewsItem[] = [];
  let duplicatesByUrl = 0;
  let irrelevant = 0;
  let invalid = 0;

  for (const r of raw) {
    if (!r.headline || Number.isNaN(Date.parse(r.publishedAt))) {
      invalid++;
      continue;
    }
    const id = itemId(r);
    if (seen.has(id)) {
      duplicatesByUrl++;
      continue;
    }
    const m = matchCompanies(r, companies);
    if (!m.relevance) {
      irrelevant++;
      continue;
    }
    seen.add(id);
    items.push(
      classifyItem({
        ...r,
        summary: r.summary ?? '',
        id,
        symbols: m.symbols,
        industrySymbols: m.industrySymbols,
        relevance: m.relevance,
        demo: r.demo === true,
      })
    );
  }

  const events = groupIntoEvents(items, companyTokens(companies));
  const rank = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
  events.sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || rank[a.importance] - rank[b.importance]
  );

  return {
    events,
    stats: {
      received: raw.length,
      duplicatesByUrl,
      irrelevant,
      invalid,
      items: items.length,
      events: events.length,
    },
  };
}
