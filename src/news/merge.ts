import type { RawNewsItem } from '../types';
import { canonicalUrl } from '../utils/id';

/**
 * Merge stories from a fresh fetch and an earlier file: newest first,
 * de-duplicated by canonical URL (the fresh copy wins), anything older than
 * `keepMs` dropped, capped at `max`.
 */
export function mergeItems(previous: RawNewsItem[], fresh: RawNewsItem[], now: number, keepMs: number, max: number): RawNewsItem[] {
  const cutoff = now - keepMs;
  const seen = new Set<string>();
  return [...fresh, ...previous]
    .filter((i) => Date.parse(i.publishedAt) >= cutoff)
    .filter((i) => {
      const k = canonicalUrl(i.url);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, max);
}
