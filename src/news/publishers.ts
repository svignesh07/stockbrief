import type { RawNewsItem } from '../types';

/**
 * The same story is usually published by dozens of outlets. Only these
 * publishers are collected (everything else is dropped when the news files
 * are built); a reader can untick any of them. Official sources (RBI) are
 * always kept.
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
  publishers: string[];
}

/** Stories from a publisher that is not chosen are not collected at all; unticking one here hides its stories. */
export function keepItem(item: Pick<RawNewsItem, 'sourceName' | 'sourceType' | 'demo'>, prefs: PublisherPrefs): boolean {
  if (item.sourceType === 'official' || item.demo) return true;
  const id = publisherIdOf(item.sourceName);
  return id !== null && prefs.publishers.includes(id);
}
