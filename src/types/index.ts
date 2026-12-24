export const IMPORTANCE_LEVELS = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
export type Importance = (typeof IMPORTANCE_LEVELS)[number];

export const SENTIMENTS = ['POSITIVE', 'NEGATIVE', 'NEUTRAL', 'MIXED'] as const;
export type Sentiment = (typeof SENTIMENTS)[number];

export type SourceType = 'official' | 'journalism' | 'industry';
export type HoldingStatus = 'OWNED' | 'WATCHLIST';
export type Exchange = 'NSE' | 'BSE';
export type Relevance = 'direct' | 'industry';

export const EVENT_CATEGORIES = [
  'Financial results',
  'Revenue',
  'Profitability',
  'Debt',
  'Fundraising',
  'Corporate governance',
  'Regulatory action',
  'Fraud',
  'Cybersecurity',
  'Litigation',
  'Management changes',
  'Product launches',
  'Market share',
  'Competition',
  'Industry developments',
  'Corporate actions',
  'General',
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export interface Transaction {
  id: string;
  /** ISO date (YYYY-MM-DD) or empty when unknown. */
  date: string;
  quantity: number;
  /** Price per share in INR: what you paid for a purchase, what you received for a sale. */
  price: number;
  /** Absent (or 'BUY') for a purchase; 'SELL' for a sale of shares you hold. */
  side?: 'BUY' | 'SELL';
  /** True for the editable demo position shipped with the app. */
  isSample?: boolean;
}

export interface Company {
  id: string;
  name: string;
  symbol: string;
  exchange: Exchange;
  status: HoldingStatus;
  /** Company website domain used only to show its logo, e.g. "olaelectric.com". */
  website?: string;
  /** Extra names used to recognise the company in headlines. */
  aliases: string[];
  /** Phrases that mark sector news relevant to this company. */
  industryKeywords: string[];
  thesis: string;
  horizon: string;
  notes: string;
  transactions: Transaction[];
}

/** A story exactly as a source adapter returns it, before relevance/classification. */
export interface RawNewsItem {
  url: string;
  headline: string;
  summary: string;
  /** ISO timestamp. */
  publishedAt: string;
  sourceId: string;
  sourceName: string;
  sourceType: SourceType;
  /** Symbols the fetch query was about (e.g. a per-company search). */
  hintSymbols?: string[];
  demo?: boolean;
}

export interface NewsItem extends RawNewsItem {
  id: string;
  symbols: string[];
  industrySymbols: string[];
  relevance: Relevance;
  importance: Importance;
  sentiment: Sentiment;
  category: EventCategory;
  /** Plain-language explanation of every rule that fired. */
  reasons: string[];
  /** True when the wording is hedged (reportedly, may, sources said...). */
  hedged: boolean;
  demo: boolean;
}

/** One real-world development, possibly reported by several articles. */
export interface NewsEvent {
  id: string;
  headline: string;
  summary: string;
  items: NewsItem[];
  symbols: string[];
  industrySymbols: string[];
  relevance: Relevance;
  importance: Importance;
  sentiment: Sentiment;
  category: EventCategory;
  reasons: string[];
  /** Latest publication time among the member articles. */
  publishedAt: string;
  firstPublishedAt: string;
  hasOfficial: boolean;
  hedged: boolean;
  demo: boolean;
  sourceNames: string[];
}

export interface SavedStory {
  itemIds: string[];
  headline: string;
  url: string;
  sourceName: string;
  publishedAt: string;
  symbols: string[];
  savedAt: string;
  demo: boolean;
}

export type ThemePreference = 'system' | 'light' | 'dark';
/** News is only kept for 48 hours. 'all' means "no time filter" and is not offered in the UI. */
export type TimeWindow = '24h' | '48h' | 'all';

export interface Preferences {
  theme: ThemePreference;
  demoMode: boolean;
  /** Load company logos from each company's own website (off = initials only). */
  showLogos: boolean;
  briefingWindow: TimeWindow;
  /** Optional user-supplied CORS proxy prefix, e.g. their own Cloudflare Worker. */
  corsProxy: string;
  /** Per-source enable overrides keyed by source id. */
  sources: Record<string, boolean>;
  /** Publishers whose stories are shown (see src/news/publishers.ts). Only these are collected at all. */
  publishers: string[];
}

export interface AppState {
  version: 1;
  companies: Company[];
  /** Keyed by the id of the event's primary item. */
  saved: Record<string, SavedStory>;
  /** Article ids that have been read. */
  read: Record<string, true>;
  prefs: Preferences;
}

export interface SourceStatus {
  sourceId: string;
  sourceName: string;
  state: 'ok' | 'failed' | 'skipped' | 'unsupported';
  itemCount: number;
  message?: string;
  /** For snapshot sources: when the snapshot was generated upstream. */
  generatedAt?: string | null;
  checkedAt: string;
}

export interface NewsCache {
  items: RawNewsItem[];
  statuses: SourceStatus[];
  /** Last time at least one live source returned successfully. */
  lastSuccessAt: string | null;
  /** Freshest "generated at" among snapshot sources, if any. */
  dataAsOf: string | null;
  lastAttemptAt: string | null;
  /** UPPERCASE symbol -> when that company's news was last searched (per-company shards). */
  companyAsOf?: Record<string, string>;
}
