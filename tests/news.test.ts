import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import { parseFeed, feedToRaw } from '../src/news/parsers/rss';
import { matchCompanies, symbolMentioned } from '../src/services/relevance';
import { classify } from '../src/classification/rules';
import { processNews } from '../src/news/pipeline';
import { DEFAULT_FILTERS, filterEvents } from '../src/news/filters';
import { collectNews, dataFreshness, EMPTY_CACHE } from '../src/news/collector';
import { createDemoNews } from '../src/data/demoNews';
import { explainImpact } from '../src/classification/impact';
import type { RawNewsItem } from '../src/types';

const companies = createDefaultCompanies();
const NOW = Date.parse('2025-06-10T06:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();

function raw(headline: string, over: Partial<RawNewsItem> = {}): RawNewsItem {
  return {
    url: 'https://example.test/' + encodeURIComponent(headline),
    headline,
    summary: '',
    publishedAt: hoursAgo(2),
    sourceId: 's',
    sourceName: 'Outlet',
    sourceType: 'journalism',
    ...over,
  };
}

// ---------------------------------------------------------------- RSS parsing
const RSS = `<?xml version="1.0"?><rss version="2.0"><channel>
<item><title><![CDATA[Bank of Maharashtra Q2 profit rises 12% &amp; NPA falls - Mint]]></title>
<link>https://news.test/a?utm_source=x</link><pubDate>Tue, 10 Jun 2025 04:00:00 GMT</pubDate>
<description><![CDATA[<p>Net profit <b>up</b> on year.</p>]]></description><source url="https://mint.test">Mint</source></item>
<item><title>No date item</title><link>https://news.test/b</link></item>
<item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>Tue, 10 Jun 2025 04:00:00 GMT</pubDate></item>
</channel></rss>`;

const ATOM = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Atom story</title>
<link rel="alternate" href="https://atom.test/1"/><updated>2025-06-10T03:00:00Z</updated><summary>Short</summary></entry></feed>`;

test('RSS parser: CDATA, entities, html stripping, source tag', () => {
  const items = parseFeed(RSS);
  assert.equal(items.length, 2); // bad link dropped
  assert.equal(items[0]!.title, 'Bank of Maharashtra Q2 profit rises 12% & NPA falls - Mint');
  assert.equal(items[0]!.description, 'Net profit up on year.');
  assert.equal(items[0]!.sourceName, 'Mint');
});

test('feedToRaw drops undated items and keeps snippets short', () => {
  const r = feedToRaw(RSS, { sourceId: 'x', sourceName: 'X', sourceType: 'journalism' });
  assert.equal(r.items.length, 1);
  assert.equal(r.skippedNoDate, 1);
  assert.equal(r.items[0]!.publishedAt, '2025-06-10T04:00:00.000Z');
});

test('Atom feeds parse', () => {
  const items = parseFeed(ATOM);
  assert.equal(items[0]!.link, 'https://atom.test/1');
  assert.equal(items[0]!.published, '2025-06-10T03:00:00.000Z');
});

// ------------------------------------------------------------------ Relevance
test('company-name, alias and ticker matching', () => {
  assert.deepEqual(matchCompanies(raw('Bank of Maharashtra launches new loan scheme'), companies).symbols, ['MAHABANK']);
  assert.deepEqual(matchCompanies(raw('Ola Electric sales fall in May'), companies).symbols, ['OLAELEC']);
  assert.deepEqual(matchCompanies(raw('Vodafone-Idea Ltd seeks AGR relief'), companies).symbols, ['IDEA']);
  assert.deepEqual(matchCompanies(raw('Shares of OLAELEC hit upper circuit'), companies).symbols, ['OLAELEC']);
});

test('ambiguous short ticker "IDEA" only matches with market context', () => {
  assert.equal(symbolMentioned('A good idea for investors', 'IDEA'), false);
  assert.equal(symbolMentioned('IDEA rallies on tariff hike', 'IDEA'), false);
  assert.equal(symbolMentioned('NSE: IDEA rallies', 'IDEA'), true);
  assert.equal(symbolMentioned('Vodafone Idea (IDEA) rallies', 'IDEA'), true);
  assert.equal(matchCompanies(raw('This is a great idea to save tax'), companies).relevance, null);
});

test('irrelevant stories do not match; sector news is "industry" relevance only', () => {
  assert.equal(matchCompanies(raw('Sensex ends higher as IT stocks rally'), companies).relevance, null);
  const m = matchCompanies(raw('Electric two-wheeler registrations jump in May'), companies);
  assert.equal(m.relevance, 'industry');
  assert.deepEqual(m.industrySymbols.sort(), ['ATHERENERG', 'OLAELEC']);
});

test('"Ola" cab news does not match Ola Electric', () => {
  assert.equal(matchCompanies(raw('Ola cabs fares to rise in Bengaluru'), companies).relevance, null);
});

// -------------------------------------------------------------- Classification
test('classification: priority, sentiment, category with reasons', () => {
  const cyber = classify({ headline: 'Bank of Maharashtra hit by ransomware attack, services disrupted', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(cyber.category, 'Cybersecurity');
  assert.equal(cyber.importance, 'CRITICAL');
  assert.equal(cyber.sentiment, 'NEGATIVE');
  assert.ok(cyber.reasons.length >= 2 && cyber.reasons[0]!.includes('ransomware'));

  const q = classify({ headline: 'Bank of Maharashtra Q2 net profit rises 20%', summary: '', sourceType: 'official' }, 'direct');
  assert.equal(q.category, 'Financial results');
  assert.equal(q.importance, 'HIGH');
  assert.equal(q.sentiment, 'POSITIVE');

  const loss = classify({ headline: 'Ola Electric narrows loss in Q4', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(loss.sentiment, 'POSITIVE', 'narrowing loss is good news');

  const widen = classify({ headline: 'Ola Electric posts wider net loss in Q4', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(widen.sentiment, 'NEGATIVE');

  const raise = classify({ headline: 'Ather Energy to raise Rs 500 crore via QIP', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(raise.category, 'Fundraising');
  assert.equal(raise.sentiment, 'MIXED');
  assert.equal(raise.hedged, false);
  const hedgedRaise = classify({ headline: 'Ather Energy reportedly plans to raise funds, sources said', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(hedgedRaise.hedged, true);

  const debt = classify({ headline: 'Vodafone Idea AGR dues: government weighs relief', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(debt.category, 'Debt');
  assert.equal(debt.importance, 'HIGH');

  const penalty = classify({ headline: 'RBI imposes monetary penalty on Bank of Maharashtra', summary: '', sourceType: 'official' }, 'direct');
  assert.equal(penalty.category, 'Regulatory action');
  assert.equal(penalty.importance, 'CRITICAL');

  const plain = classify({ headline: 'Company opens new office', summary: '', sourceType: 'journalism' }, 'direct');
  assert.equal(plain.importance, 'LOW');
  assert.equal(plain.category, 'General');
});

test('industry stories are capped at MEDIUM', () => {
  const c = classify({ headline: 'Electric vehicle maker hit by fraud probe', summary: '', sourceType: 'journalism' }, 'industry');
  assert.equal(c.category, 'Fraud');
  assert.equal(c.importance, 'MEDIUM', 'would be CRITICAL for a named company, capped for sector news');
  assert.ok(c.reasons.some((r) => r.includes('Capped at MEDIUM')));
  const g = classify({ headline: 'Sector holds meeting', summary: '', sourceType: 'journalism' }, 'industry');
  assert.equal(g.importance, 'LOW');
});

// ---------------------------------------------------------------- Deduplication
test('five outlets covering the same incident become ONE event with five links', () => {
  const heads = [
    ['Bank of Maharashtra reports cyber incident, services disrupted', 'Mint'],
    ['Cyber incident hits Bank of Maharashtra; services disrupted at branches', 'ET'],
    ['Bank of Maharashtra cyberattack: services disrupted, bank says probing', 'BS'],
    ['Bank of Maharashtra services disrupted after cyber incident - Hindu BusinessLine', 'BL'],
    ['Bank of Maharashtra discloses cyber incident to exchanges, services disrupted', 'NSE filing'],
  ];
  const items = heads.map(([h, s], i) =>
    raw(h as string, { sourceName: s as string, publishedAt: hoursAgo(5 - i), sourceType: s === 'NSE filing' ? 'official' : 'journalism' })
  );
  const { events, stats } = processNews(items, companies);
  assert.equal(stats.items, 5);
  assert.equal(events.length, 1);
  assert.equal(events[0]!.items.length, 5);
  assert.equal(events[0]!.hasOfficial, true);
  assert.equal(events[0]!.headline, 'Bank of Maharashtra discloses cyber incident to exchanges, services disrupted', 'official headline leads');
  assert.equal(events[0]!.importance, 'CRITICAL');
  assert.equal(new Set(events[0]!.items.map((i) => i.url)).size, 5);
});

test('unrelated events about the SAME company are not merged', () => {
  const items = [
    raw('Bank of Maharashtra reports cyber incident, services disrupted'),
    raw('Bank of Maharashtra launches new home loan scheme for women'),
    raw('Bank of Maharashtra Q2 net profit rises 20%'),
    raw('Bank of Maharashtra Q3 net profit rises 22%'),
    raw('RBI imposes penalty on Bank of Maharashtra'),
  ];
  const { events } = processNews(items, companies);
  assert.equal(events.length, 5);
});

test('same headline on different companies is not merged', () => {
  const items = [raw('Ola Electric launches new scooter with bigger battery'), raw('Ather Energy launches new scooter with bigger battery')];
  assert.equal(processNews(items, companies).events.length, 2);
});

test('events far apart in time are not merged', () => {
  const items = [
    raw('Vodafone Idea seeks relief on AGR dues', { publishedAt: hoursAgo(1) }),
    raw('Vodafone Idea seeks relief on AGR dues from government', { publishedAt: hoursAgo(24 * 10) }),
  ];
  assert.equal(processNews(items, companies).events.length, 2);
});

test('identical URL is collapsed before grouping', () => {
  const a = raw('Vodafone Idea AGR dues relief', { url: 'https://x.test/a?utm_source=tw' });
  const b = raw('Vodafone Idea AGR dues relief', { url: 'https://x.test/a' });
  const { stats, events } = processNews([a, b], companies);
  assert.equal(stats.duplicatesByUrl, 1);
  assert.equal(events.length, 1);
});

test('irrelevant and undated stories are dropped, never shown', () => {
  const { events, stats } = processNews([raw('Sensex rallies 500 points'), raw('Bank of Maharashtra news', { publishedAt: 'garbage' })], companies);
  assert.equal(events.length, 0);
  assert.equal(stats.irrelevant, 1);
  assert.equal(stats.invalid, 1);
});

// -------------------------------------------------------------------- Filters
test('filtering by every dimension', () => {
  const items = [
    raw('Bank of Maharashtra reports cyber incident, services disrupted', { sourceName: 'Mint', publishedAt: hoursAgo(2) }),
    raw('Ola Electric launches new scooter', { sourceName: 'ET', publishedAt: hoursAgo(48) }),
    raw('Vodafone Idea AGR dues relief sought', { sourceName: 'BS', publishedAt: hoursAgo(24 * 20) }),
    raw('Electric scooter registrations jump', { sourceName: 'ET', publishedAt: hoursAgo(3) }),
  ];
  const { events } = processNews(items, companies);
  const ctx = { now: NOW };
  const f = (p: Partial<typeof DEFAULT_FILTERS>) => filterEvents(events, { ...DEFAULT_FILTERS, window: 'all', ...p }, ctx);
  assert.equal(f({}).length, 4);
  assert.equal(f({ window: '24h' }).length, 2);
  assert.equal(f({ window: '48h' }).length, 3, 'the item exactly 48 h old is inside, the 20-day-old one is not');
  assert.equal(f({ importance: 'CRITICAL' }).length, 1);
  assert.equal(f({ sentiment: 'NEGATIVE' }).every((e) => e.sentiment === 'NEGATIVE'), true);
  assert.equal(f({ source: 'ET' }).length, 2);
  assert.equal(f({ category: 'Cybersecurity' }).length, 1);
  assert.equal(f({ symbol: 'OLAELEC' }).length, 2); // direct + industry
  assert.equal(f({ relevance: 'industry' }).length, 1);
  assert.equal(f({ query: 'scooter' }).length, 2);
  assert.equal(f({ query: 'agr dues' }).length, 1);
  assert.equal(f({ query: 'idea' }).length, 1, 'company name search');
  assert.equal(f({ query: 'nothing matches this' }).length, 0);
  const first = events[0]!;
  assert.equal(filterEvents(events, { ...DEFAULT_FILTERS, window: 'all', unreadOnly: true }, { now: NOW, isRead: (e) => e.id === first.id }).length, 3);
  assert.equal(filterEvents(events, { ...DEFAULT_FILTERS, window: 'all', savedOnly: true }, { now: NOW, isSaved: (e) => e.id === first.id }).length, 1);
});

// ------------------------------------------------------- Demo + impact + facts
test('demo stories are labelled, linkless and de-duplicated', () => {
  const demo = createDemoNews(NOW);
  assert.ok(demo.every((d) => d.demo && d.headline.startsWith('[DEMO]') && d.url === ''));
  const { events } = processNews(demo, companies);
  assert.ok(events.every((e) => e.demo));
  const cyber = events.find((e) => e.category === 'Cybersecurity')!;
  assert.equal(cyber.items.length, 3, 'three demo outlets merge into one event');
  const cats = new Set(events.map((e) => e.category));
  for (const c of ['Cybersecurity', 'Financial results', 'Fundraising', 'Debt', 'Market share']) assert.ok(cats.has(c as never), c);
});

test('impact explanation separates verified facts from media claims and never advises', () => {
  const items = [
    raw('Bank of Maharashtra discloses cyber incident, services disrupted', { sourceName: 'NSE', sourceType: 'official' }),
    raw('Bank of Maharashtra cyber incident disrupts services, reportedly', { sourceName: 'Mint' }),
  ];
  const e = processNews(items, companies).events[0]!;
  const x = explainImpact(e, companies);
  assert.equal(x.verifiedFacts.length, 1);
  assert.match(x.verifiedFacts[0]!, /NSE published/);
  assert.match(x.mediaReported.join(' '), /Mint reported/);
  const all = JSON.stringify(x).toLowerCase();
  assert.doesNotMatch(all, /\b(you should (buy|sell)|buy now|sell now|recommend)/);
  const unofficial = explainImpact(processNews([raw('Bank of Maharashtra cyber incident')], companies).events[0]!, companies);
  assert.match(unofficial.mediaReported.join(' '), /No official disclosure/);
});

// ------------------------------------------------------ Collector / resilience
const okText = (t: string) => Promise.resolve({ ok: true, status: 200, text: async () => t });

test('one failing source never breaks the others; failures are reported', async () => {
  const snapshot = JSON.stringify({ generatedAt: '2025-06-10T05:00:00.000Z', sources: [], items: [raw('Vodafone Idea AGR dues relief')] });
  const fetchFn = (url: string) => {
    if (url.includes('data/news-feed.json')) return okText(snapshot);
    if (url.includes('rbi.org.in')) return Promise.reject(new TypeError('Failed to fetch'));
    return Promise.resolve({ ok: false, status: 500, text: async () => '' });
  };
  const { cache, anySuccess } = await collectNews(null, {
    fetchFn,
    companies,
    prefs: { sources: { 'et-markets': true }, corsProxy: '' },
    baseUrl: './',
    now: () => new Date(NOW),
  });
  assert.equal(anySuccess, true);
  assert.equal(cache.items.length, 1);
  const by = Object.fromEntries(cache.statuses.map((s) => [s.sourceId, s]));
  assert.equal(by['snapshot']!.state, 'ok');
  assert.equal(by['rbi-press']!.state, 'failed');
  assert.match(by['rbi-press']!.message ?? '', /CORS|offline/);
  assert.equal(by['et-markets']!.state, 'failed');
  assert.match(by['et-markets']!.message ?? '', /500/);
  assert.equal(by['nse-announcements']!.state, 'unsupported');
  assert.equal(by['mint-markets']!.state, 'skipped');
  assert.equal(cache.dataAsOf, '2025-06-10T05:00:00.000Z');
  assert.equal(dataFreshness(cache, NOW), 'fresh');
  assert.equal(dataFreshness(cache, NOW + 30 * 3600_000), 'stale');
});

test('offline: previous cache is kept and nothing is faked', async () => {
  const previous = {
    ...EMPTY_CACHE,
    items: [raw('Vodafone Idea AGR dues relief')],
    lastSuccessAt: '2025-06-09T05:00:00.000Z',
    dataAsOf: '2025-06-09T04:00:00.000Z',
  };
  const { cache, anySuccess } = await collectNews(previous, {
    fetchFn: () => Promise.reject(new TypeError('Failed to fetch')),
    companies,
    prefs: { sources: {}, corsProxy: '' },
    baseUrl: './',
    now: () => new Date(NOW),
  });
  assert.equal(anySuccess, false);
  assert.equal(cache.items.length, 1);
  assert.equal(cache.lastSuccessAt, '2025-06-09T05:00:00.000Z', 'last SUCCESS is not overwritten by a failed attempt');
  assert.equal(cache.lastAttemptAt, new Date(NOW).toISOString());
});

test('an empty (never generated) snapshot is not a successful refresh', async () => {
  const fetchFn = (url: string) =>
    url.includes('news-feed.json') ? okText('{"generatedAt":null,"sources":[],"items":[]}') : Promise.reject(new TypeError('Failed to fetch'));
  const { cache, anySuccess } = await collectNews(null, { fetchFn, companies, prefs: { sources: {}, corsProxy: '' }, baseUrl: './', now: () => new Date(NOW) });
  assert.equal(anySuccess, false);
  assert.equal(cache.lastSuccessAt, null);
  assert.equal(dataFreshness(cache, NOW), 'none');
  assert.match(cache.statuses.find((s) => s.sourceId === 'snapshot')!.message ?? '', /No snapshot/);
});

// ---------------------------------------------------------------- Briefing + logos
import { buildBriefing } from '../src/news/briefing';
import { normalizeDomain } from '../src/services/portfolio';

test('briefing sentence is derived from real events only', () => {
  const none = buildBriefing([], companies, '24h');
  assert.equal(none.headline, 'No stories about your companies in the last 24 hours.');
  const { events } = processNews(
    [raw('Bank of Maharashtra reports cyber incident, services disrupted'), raw('Bank of Maharashtra launches new home loan scheme')],
    companies
  );
  const b = buildBriefing(events, companies, '24h');
  assert.equal(b.headline, 'One issue needs your attention in the last 24 hours.');
  assert.match(b.lines[0]!, /^Bank of Maharashtra: security incident, critical priority, negative\. Latest: Bank of Maharashtra reports cyber incident, services disrupted$/);
  assert.deepEqual(b.counts, { total: 2, high: 1, positive: 0, negative: 1 });
  const quiet = buildBriefing(processNews([raw('Bank of Maharashtra opens new branch in Pune')], companies).events, companies, '48h');
  assert.match(quiet.headline, /^Nothing needs your attention in the last 48 hours\. One routine story to skim\.$/);
});

test('many reports of one incident roll up into a single briefing storyline', () => {
  const { events } = processNews(
    [
      raw('Bank of Maharashtra cyber fraud: Rs 92 crore siphoned off'),
      raw('Hackers breach Bank of Maharashtra OTP system'),
      raw('Bank of Maharashtra shares tank after cyber attack'),
      raw('Bank of Maharashtra reports data breach, police probe begins'),
    ],
    companies
  );
  const b = buildBriefing(events, companies, '24h');
  assert.equal(b.headline, 'One issue needs your attention in the last 24 hours.');
  assert.equal(b.lines.length, 1);
  assert.equal(new Set(b.lines).size, b.lines.length);
  assert.match(b.lines[0]!, /security incident.*\(\d+ reports\)\. Latest: /);
});

test('website domains are normalised and junk is rejected', () => {
  assert.equal(normalizeDomain('https://www.OlaElectric.com/about?x=1'), 'olaelectric.com');
  assert.equal(normalizeDomain('myvi.in'), 'myvi.in');
  assert.equal(normalizeDomain('not a domain'), null);
  assert.equal(normalizeDomain('javascript:alert(1)'), null);
  assert.equal(normalizeDomain(''), null);
  assert.equal(normalizeDomain('localhost'), null);
});

test('tickers and names containing & match ordinary headlines (M&M)', () => {
  const mm = { ...companies[0]!, id: 'mm', name: 'Mahindra & Mahindra Ltd.', symbol: 'M&M', aliases: ['Mahindra & Mahindra Ltd.'] };
  const hit = (h: string) => matchCompanies({ headline: h, summary: '' }, [mm]).relevance;
  assert.equal(hit('M&M launches new SUV'), 'direct');
  assert.equal(hit('Shares of M&M, Tata Motors fall'), 'direct');
  assert.equal(hit('Mahindra and Mahindra Q2 profit up 20%'), 'direct');
  assert.equal(hit('Mahindra & Mahindra shares rise 3%'), 'direct');
  assert.equal(hit('Tech Mahindra wins a deal'), null, 'a different company is not matched');
  assert.equal(matchCompanies({ headline: 'M&MFIN disburses more loans', summary: '' }, [mm]).relevance, null, 'M&MFIN is a different ticker');
});
