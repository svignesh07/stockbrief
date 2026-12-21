import type { Company, EventCategory, NewsEvent, TimeWindow } from '../types';

export interface Briefing {
  headline: string;
  lines: string[];
  counts: { total: number; high: number; positive: number; negative: number };
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const RANK = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;

export function windowPhrase(w: TimeWindow): string {
  return w === '24h' ? 'in the last 24 hours' : w === '7d' ? 'in the last 7 days' : w === '30d' ? 'in the last 30 days' : 'overall';
}

/** Categories that outlets use interchangeably for the same incident are rolled into one topic. */
const TOPIC_FAMILY: Partial<Record<EventCategory, string>> = { Fraud: 'security incident', Cybersecurity: 'security incident' };
const topicOf = (c: EventCategory): string => TOPIC_FAMILY[c] ?? c.toLowerCase();

interface Storyline {
  names: string;
  topic: string;
  events: NewsEvent[]; // already ordered most important / most recent first
  reports: number;
}

/**
 * The grouper is deliberately conservative, so one big incident reported by many
 * outlets still arrives as dozens of events. For the briefing, roll the
 * high-priority events up into one storyline per company and topic.
 */
function toStorylines(important: NewsEvent[], companies: Company[]): Storyline[] {
  const map = new Map<string, Storyline>();
  for (const e of important) {
    const names = e.symbols.map((s) => companies.find((c) => c.symbol === s)?.name ?? s).join(' and ');
    const topic = topicOf(e.category);
    const key = `${e.demo ? 'demo|' : ''}${[...e.symbols].sort().join(',')}|${topic}`;
    const s = map.get(key) ?? { names, topic, events: [], reports: 0 };
    s.events.push(e);
    s.reports += e.items.length;
    map.set(key, s);
  }
  return [...map.values()]; // Map keeps insertion order = order of the most important event
}

function describe(s: Storyline): string {
  const lead = s.events[0] as NewsEvent;
  const sentiments = new Set(s.events.map((e) => e.sentiment));
  const sentiment = sentiments.size === 1 ? lead.sentiment.toLowerCase() : 'mixed';
  const importance = s.events.reduce((best, e) => (RANK[e.importance] < RANK[best] ? e.importance : best), lead.importance);
  const reports = s.reports === 1 ? '' : ` (${s.reports} reports)`;
  return `${lead.demo ? 'Demo: ' : ''}${s.names}: ${s.topic}, ${importance.toLowerCase()} priority, ${sentiment}${reports}. Latest: ${lead.headline}`;
}

/**
 * Turns the day's de-duplicated events into one plain sentence plus up to three
 * supporting lines (one per storyline). Everything is derived from real events and
 * the rule-based labels; nothing is invented. `events` must already be filtered to the window.
 */
export function buildBriefing(events: NewsEvent[], companies: Company[], window: TimeWindow): Briefing {
  const direct = events.filter((e) => e.relevance === 'direct');
  const important = direct
    .filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH')
    .sort((a, b) => RANK[a.importance] - RANK[b.importance] || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const counts = {
    total: direct.length,
    high: important.length,
    positive: direct.filter((e) => e.sentiment === 'POSITIVE').length,
    negative: direct.filter((e) => e.sentiment === 'NEGATIVE').length,
  };
  const when = windowPhrase(window);
  const storylines = toStorylines(important, companies);

  let headline: string;
  if (!direct.length) headline = `No stories about your companies ${when}.`;
  else if (!important.length) headline = `Nothing needs your attention ${when}. ${direct.length === 1 ? 'One routine story' : `${direct.length} routine stories`} to skim.`;
  else {
    const n = storylines.length;
    const word = WORDS[n] ?? String(n);
    headline = `${word} ${n === 1 ? 'issue needs' : 'issues need'} your attention ${when}.`;
  }

  const lines = storylines.slice(0, 3).map(describe);
  return { headline, lines, counts };
}
