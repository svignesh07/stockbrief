import type { RawNewsItem } from '../types';

/**
 * The same story is usually published by dozens of outlets. These are the
 * publishers a reader can choose to keep; everything else is hidden (not
 * deleted) while the filter is on. Official sources (RBI) are never hidden.
 *
 * Google News reports the publisher name per story, e.g. "Livemint",
 * "The Hindu BusinessLine", "NDTV Profit". Matching is by name prefix so
 * small variations ("Mint", "Livemint") still match.
 */
export interface PublisherDef {
  id: string;
  name: string;
  /** Lower-case name patterns, tested against the start of the publisher name. */
  patterns: RegExp[];
}

export const PUBLISHERS: PublisherDef[] = [
  { id: 'the-hindu', name: 'The Hindu (incl. BusinessLine)', patterns: [/^the hindu\b/, /^businessline\b/, /^hindu businessline\b/] },
  { id: 'economic-times', name: 'The Economic Times', patterns: [/^(the )?economic times\b/, /^et (markets|now|prime|realty|telecom|auto|energyworld)\b/] },
  { id: 'mint', name: 'Mint', patterns: [/^live ?mint\b/, /^mint\b/] },
  { id: 'rediff', name: 'Rediff.com', patterns: [/^rediff/] },
  { id: 'ndtv-profit', name: 'NDTV Profit', patterns: [/^ndtv profit\b/] },
  { id: 'india-today', name: 'India Today', patterns: [/^india today\b/] },
];

export const DEFAULT_PUBLISHER_IDS = PUBLISHERS.map((p) => p.id);

export function publisherIdOf(sourceName: string): string | null {
  const n = sourceName.trim().toLowerCase();
  for (const p of PUBLISHERS) if (p.patterns.some((re) => re.test(n))) return p.id;
  return null;
}

export interface PublisherPrefs {
  publisherFilter: boolean;
  publishers: string[];
}

export function keepItem(item: Pick<RawNewsItem, 'sourceName' | 'sourceType' | 'demo'>, prefs: PublisherPrefs): boolean {
  if (!prefs.publisherFilter) return true;
  if (item.sourceType === 'official' || item.demo) return true;
  const id = publisherIdOf(item.sourceName);
  return id !== null && prefs.publishers.includes(id);
}

export function filterByPublisher<T extends Pick<RawNewsItem, 'sourceName' | 'sourceType' | 'demo'>>(items: T[], prefs: PublisherPrefs): { kept: T[]; hidden: number } {
  if (!prefs.publisherFilter) return { kept: items, hidden: 0 };
  const kept = items.filter((i) => keepItem(i, prefs));
  return { kept, hidden: items.length - kept.length };
}
