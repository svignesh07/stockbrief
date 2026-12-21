import type { RawNewsItem } from '../types';

/**
 * DEMO STORIES - entirely fictional illustrations of what the app does.
 * They do NOT describe real events at any real company. Every headline is
 * prefixed "[DEMO]", every item is flagged demo:true, they never have a link,
 * and the UI shows a DEMO badge plus a banner whenever they are visible.
 * They are only ever included when the user switches demo mode on.
 */
export const DEMO_PREFIX = '[DEMO] ';

interface Seed {
  hoursAgo: number;
  headline: string;
  summary: string;
  sourceName: string;
  sourceType: RawNewsItem['sourceType'];
  symbols: string[];
}

const SEEDS: Seed[] = [
  // A bank cyber-security incident covered by three outlets (shows de-duplication)
  {
    hoursAgo: 3,
    headline: 'Public sector bank reports cyber incident, some services disrupted',
    summary: 'Fictional example: a lender says it detected unusual activity on part of its systems.',
    sourceName: 'Demo Wire',
    sourceType: 'journalism',
    symbols: ['MAHABANK'],
  },
  {
    hoursAgo: 2,
    headline: 'Cyber incident hits public sector bank; services disrupted at branches',
    summary: 'Fictional example: customers reported delays; the bank has not given a cause.',
    sourceName: 'Demo Business Daily',
    sourceType: 'journalism',
    symbols: ['MAHABANK'],
  },
  {
    hoursAgo: 1,
    headline: 'Bank discloses cyber incident to exchanges, says services disrupted',
    summary: 'Fictional example of an official exchange disclosure about the same incident.',
    sourceName: 'Demo Exchange Filing',
    sourceType: 'official',
    symbols: ['MAHABANK'],
  },
  // Quarterly earnings
  {
    hoursAgo: 20,
    headline: 'Public sector bank Q2 net profit rises, gross NPA improves',
    summary: 'Fictional example: quarterly results announcement with improving asset quality.',
    sourceName: 'Demo Exchange Filing',
    sourceType: 'official',
    symbols: ['MAHABANK'],
  },
  // EV registrations
  {
    hoursAgo: 30,
    headline: 'Electric two-wheeler registrations rise month-on-month, registration data shows',
    summary: 'Fictional example: monthly registration figures for electric scooter makers.',
    sourceName: 'Demo Auto Desk',
    sourceType: 'journalism',
    symbols: ['OLAELEC', 'ATHERENERG'],
  },
  // Fundraising (hedged wording)
  {
    hoursAgo: 40,
    headline: 'EV maker reportedly plans to raise funds through QIP, sources said',
    summary: 'Fictional example: unconfirmed report of a possible capital raise.',
    sourceName: 'Demo Markets Today',
    sourceType: 'journalism',
    symbols: ['ATHERENERG'],
  },
  // Telecom debt
  {
    hoursAgo: 50,
    headline: 'Telecom operator seeks relief on AGR dues; government considering options',
    summary: 'Fictional example: discussion about deferring statutory dues.',
    sourceName: 'Demo Business Daily',
    sourceType: 'journalism',
    symbols: ['IDEA'],
  },
];

export function createDemoNews(now: number = Date.now()): RawNewsItem[] {
  return SEEDS.map((s, i) => ({
    url: '',
    headline: DEMO_PREFIX + s.headline,
    summary: s.summary,
    publishedAt: new Date(now - s.hoursAgo * 3600 * 1000).toISOString(),
    sourceId: `demo-${i}`,
    sourceName: s.sourceName,
    sourceType: s.sourceType,
    hintSymbols: s.symbols,
    demo: true,
  }));
}
