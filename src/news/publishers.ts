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
  /** Web domains, used to restrict a search to this publisher (site:). */
  sites: string[];
}

export const PUBLISHERS: PublisherDef[] = [
  { id: 'the-hindu', name: 'The Hindu (incl. BusinessLine)', patterns: [/^the hindu\b/, /^businessline\b/, /^hindu businessline\b/], sites: ['thehindu.com', 'thehindubusinessline.com'] },
  { id: 'economic-times', name: 'The Economic Times', patterns: [/^(the )?economic times\b/, /^et /, /economictimes\.indiatimes\.com$/], sites: ['economictimes.indiatimes.com'] },
  { id: 'mint', name: 'Mint', patterns: [/^live ?mint\b/, /^mint\b/], sites: ['livemint.com'] },
  { id: 'rediff', name: 'Rediff.com', patterns: [/^rediff/, /^money\.rediff/], sites: ['rediff.com'] },
  { id: 'ndtv-profit', name: 'NDTV Profit', patterns: [/^ndtv profit\b/], sites: ['ndtvprofit.com'] },
  { id: 'cnbc-tv18', name: 'CNBC TV18', patterns: [/^cnbc[- ]?tv ?18\b/], sites: ['cnbctv18.com'] },
  { id: 'business-today', name: 'Business Today', patterns: [/^business today\b/], sites: ['businesstoday.in'] },
  { id: 'india-today', name: 'India Today', patterns: [/^india today\b/], sites: ['indiatoday.in'] },
];

/** Domains of the given publishers (all of them by default). */
export function publisherSites(ids: string[] = PUBLISHERS.map((p) => p.id)): string[] {
  return PUBLISHERS.filter((p) => ids.includes(p.id)).flatMap((p) => p.sites);
}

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
