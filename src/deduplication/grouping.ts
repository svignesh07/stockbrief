import type { NewsEvent, NewsItem, Importance, Sentiment } from '../types';
import { bump, maxImportance } from '../classification/rules';
import { containment, jaccard, numericTokens, periodTokens, setsDisjoint, tokenize } from './similarity';
import { normalizeHeadline } from '../utils/text';
import { hashString } from '../utils/id';

/** Words that are generic to finance headlines and say nothing about *which* event it is. */
const FILLER = new Set(['demo', 'bank', 'company', 'firm', 'group', 'telecom', 'ev', 'electric', 'sector', 'market', 'markets']);

const MAX_GAP_MS = 72 * 3600 * 1000;

export interface Prepared {
  item: NewsItem;
  tokens: string[];
  distinctive: Set<string>;
  periods: Set<string>;
  numbers: Set<string>;
  normalized: string;
}

function prepare(item: NewsItem, ignore: ReadonlySet<string>): Prepared {
  const tokens = tokenize(item.headline);
  const distinctive = new Set(tokens.filter((t) => !ignore.has(t) && !FILLER.has(t)));
  return {
    item,
    tokens,
    distinctive,
    periods: periodTokens(tokens),
    numbers: numericTokens(tokens),
    normalized: normalizeHeadline(item.headline),
  };
}

/**
 * Are two articles about the same real-world event?
 *
 * Conservative on purpose: wrongly merging two different events hides news,
 * whereas failing to merge only costs the reader one extra card.
 */
export function isSameEvent(a: Prepared, b: Prepared): boolean {
  if (a.item.id === b.item.id) return true;
  if (Math.abs(Date.parse(a.item.publishedAt) - Date.parse(b.item.publishedAt)) > MAX_GAP_MS) return false;

  // Never merge across different companies.
  const sa = a.item.symbols.length ? a.item.symbols : a.item.industrySymbols;
  const sb = b.item.symbols.length ? b.item.symbols : b.item.industrySymbols;
  if (sa.length && sb.length && !sa.some((s) => sb.includes(s))) return false;
  if (a.item.demo !== b.item.demo) return false;

  if (a.normalized === b.normalized && a.normalized.length > 0) return true;

  // Different reporting periods or different headline figures => different events.
  if (a.periods.size && b.periods.size && setsDisjoint(a.periods, b.periods)) return false;

  const da = a.distinctive;
  const db = b.distinctive;
  const minSize = Math.min(da.size, db.size);
  if (minSize < 2) return false;

  const jac = jaccard(da, db);
  const con = containment(da, db);

  if (a.numbers.size && b.numbers.size && setsDisjoint(a.numbers, b.numbers) && jac < 0.75) return false;

  // Clearly different categories need much stronger textual evidence.
  const categoryClash = a.item.category !== b.item.category && a.item.category !== 'General' && b.item.category !== 'General';
  if (categoryClash && jac < 0.6) return false;

  if (jac >= 0.5) return true;
  if (con >= 0.8 && minSize >= 3) return true;
  return false;
}

class UnionFind {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    let r = x;
    while (this.parent[r] !== r) r = this.parent[r] as number;
    let cur = x;
    while (this.parent[cur] !== r) {
      const next = this.parent[cur] as number;
      this.parent[cur] = r;
      cur = next;
    }
    return r;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

const SOURCE_RANK = { official: 0, journalism: 1, industry: 2 } as const;

function combineSentiment(items: NewsItem[]): Sentiment {
  const set = new Set(items.map((i) => i.sentiment));
  const pos = set.has('POSITIVE');
  const neg = set.has('NEGATIVE');
  if (set.has('MIXED') || (pos && neg)) return 'MIXED';
  if (pos) return 'POSITIVE';
  if (neg) return 'NEGATIVE';
  return 'NEUTRAL';
}

function buildEvent(group: NewsItem[]): NewsEvent {
  const items = [...group].sort((a, b) => Date.parse(a.publishedAt) - Date.parse(b.publishedAt));
  const first = items[0] as NewsItem;
  const lead =
    [...items].sort(
      (a, b) =>
        SOURCE_RANK[a.sourceType] - SOURCE_RANK[b.sourceType] || Date.parse(a.publishedAt) - Date.parse(b.publishedAt)
    )[0] ?? first;

  let importance: Importance = items.reduce<Importance>((acc, i) => maxImportance(acc, i.importance), 'LOW');
  const reasons = [...lead.reasons];
  const sourceNames = [...new Set(items.map((i) => i.sourceName))];
  if (sourceNames.length >= 3 && importance === 'MEDIUM') {
    importance = bump(importance, 1);
    reasons.push(`Raised MEDIUM -> HIGH because ${sourceNames.length} different outlets covered it.`);
  } else if (sourceNames.length >= 2) {
    reasons.push(`Reported by ${sourceNames.length} outlets: ${sourceNames.join(', ')}.`);
  }

  const symbols = [...new Set(items.flatMap((i) => i.symbols))];
  const industrySymbols = [...new Set(items.flatMap((i) => i.industrySymbols))];
  const latest = items[items.length - 1] as NewsItem;

  return {
    id: 'ev-' + hashString(first.id + ':' + lead.id),
    headline: lead.headline,
    summary: lead.summary,
    items,
    symbols,
    industrySymbols,
    relevance: symbols.length ? 'direct' : 'industry',
    importance,
    sentiment: combineSentiment(items),
    category: lead.category,
    reasons,
    publishedAt: latest.publishedAt,
    firstPublishedAt: first.publishedAt,
    hasOfficial: items.some((i) => i.sourceType === 'official'),
    hedged: items.every((i) => i.hedged),
    demo: items.every((i) => i.demo),
    sourceNames,
  };
}

/** Cluster articles into events. `ignoreTokens` = company-identifying words. */
export function groupIntoEvents(items: NewsItem[], ignoreTokens: ReadonlySet<string> = new Set()): NewsEvent[] {
  const prepared = items.map((i) => prepare(i, ignoreTokens));
  const uf = new UnionFind(prepared.length);
  for (let i = 0; i < prepared.length; i++) {
    for (let j = i + 1; j < prepared.length; j++) {
      if (isSameEvent(prepared[i] as Prepared, prepared[j] as Prepared)) uf.union(i, j);
    }
  }
  const groups = new Map<number, NewsItem[]>();
  prepared.forEach((p, idx) => {
    const root = uf.find(idx);
    const arr = groups.get(root) ?? [];
    arr.push(p.item);
    groups.set(root, arr);
  });
  return [...groups.values()].map(buildEvent);
}
