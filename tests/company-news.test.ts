import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCompanyNews, keepChosenPublishers } from '../scripts/fetch-company-news';
import type { ShardIndex } from '../src/news/schedule';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const feed = (n: number, ageDays = 0, outlet = 'Livemint') =>
  `<?xml version="1.0"?><rss><channel>${Array.from({ length: n }, (_, i) =>
    `<item><title>Story ${i} - Mint</title><link>https://example.com/a${i}</link><pubDate>${new Date(NOW - (ageDays * 24 + i) * 3600e3).toUTCString()}</pubDate><description>d</description><source url="https://example.com">${outlet}</source></item>`).join('')}</channel></rss>`;

const base = async (extra: object = {}) => ({
  outDir: await mkdtemp(join(tmpdir(), 'sb-news-')),
  now: () => NOW,
  sleep: async () => {},
  rand: () => 0.5,
  log: false,
  providers: ['google'] as Array<'google' | 'bing'>,
  ...extra,
});
const readIndex = async (dir: string) => JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')) as ShardIndex;

test('writes capped, fresh, deduped shards and an index', async () => {
  const o = await base({ budget: 3, fetchText: async () => ({ status: 200, body: feed(15) }) });
  const r = await buildCompanyNews(o);
  assert.equal(r.written, 3);
  assert.equal(r.throttled, false);
  const idx = await readIndex(o.outDir);
  const syms = Object.keys(idx.companies);
  assert.equal(syms.length, 3);
  const shard = JSON.parse(await readFile(join(o.outDir, idx.companies[syms[0]].file), 'utf8'));
  assert.equal(shard.items.length, 12, 'capped at the per-company limit');
  assert.ok(Date.parse(shard.items[0].publishedAt) >= Date.parse(shard.items[9].publishedAt), 'newest first');
});

test('drops stories from publishers that are not chosen', async () => {
  const o = await base({ budget: 1, fetchText: async () => ({ status: 200, body: feed(5, 0, 'Trade Brains') }) });
  await buildCompanyNews(o);
  const idx = await readIndex(o.outDir);
  assert.equal(Object.values(idx.companies)[0].count, 0);
});

test('caps a shard at the per-company limit', async () => {
  const o = await base({ budget: 1, fetchText: async () => ({ status: 200, body: feed(40) }) });
  await buildCompanyNews(o);
  const idx = await readIndex(o.outDir);
  const shard = JSON.parse(await readFile(join(o.outDir, Object.values(idx.companies)[0].file), 'utf8'));
  assert.equal(shard.items.length, 12);
});

test('drops stories older than 48 hours', async () => {
  const o = await base({ budget: 1, fetchText: async () => ({ status: 200, body: feed(4, 3) }) });
  await buildCompanyNews(o);
  const idx = await readIndex(o.outDir);
  assert.equal(Object.values(idx.companies)[0].count, 0);
});

test('stops at the first throttling response and sets a cool-down', async () => {
  let calls = 0;
  const o = await base({ budget: 10, fetchText: async () => (++calls === 3 ? { status: 429, body: '' } : { status: 200, body: feed(2) }) });
  const r = await buildCompanyNews(o);
  assert.equal(calls, 3);
  assert.equal(r.throttled, true);
  assert.equal(r.written, 2, 'shards fetched before the block are kept');
  const idx = await readIndex(o.outDir);
  assert.equal(idx.strikes, 1);
  assert.ok(Date.parse(idx.cooldownUntil as string) - NOW >= 6 * 3600e3 - 1000);
});

test('a cool-down blocks every later run, even a manual one, and makes no requests', async () => {
  const o = await base({ budget: 5, fetchText: async () => ({ status: 503, body: '' }) });
  await buildCompanyNews(o);
  let calls = 0;
  const later = { ...o, now: () => NOW + 3600e3, manual: true, fetchText: async () => (calls++, { status: 200, body: feed(1) }) };
  const r = await buildCompanyNews(later);
  assert.equal(calls, 0);
  assert.ok(r.skipped);
});

test('a block page returned as HTTP 200 is treated as throttling', async () => {
  const o = await base({ budget: 5, fetchText: async () => ({ status: 200, body: '<html>unusual traffic from your network</html>' }) });
  const r = await buildCompanyNews(o);
  assert.equal(r.throttled, true);
  assert.equal(r.written, 0);
});

test('an immediate automatic re-run makes no requests; a manual one does', async () => {
  const o = await base({ budget: 2, fetchText: async () => ({ status: 200, body: feed(1) }) });
  await buildCompanyNews(o);
  let calls = 0;
  const f = async () => (calls++, { status: 200, body: feed(1) });
  const soon = { ...o, now: () => NOW + 10 * 60e3, fetchText: f };
  assert.ok((await buildCompanyNews(soon)).skipped);
  assert.equal(calls, 0);
  const manual = await buildCompanyNews({ ...soon, manual: true });
  assert.ok(manual.written > 0 || manual.requested > 0);
});

test('rotation: the next run searches different, never-searched companies first', async () => {
  const o = await base({ budget: 4, fetchText: async () => ({ status: 200, body: feed(1) }) });
  await buildCompanyNews(o);
  const first = Object.keys((await readIndex(o.outDir)).companies);
  await buildCompanyNews({ ...o, now: () => NOW + 3 * 3600e3 });
  const second = Object.keys((await readIndex(o.outDir)).companies);
  assert.ok(second.length > first.length, 'coverage grows with every run');
});

test('stops after repeated non-throttle failures without a cool-down', async () => {
  let calls = 0;
  const o = await base({ budget: 20, fetchText: async () => (calls++, { status: 404, body: '' }) });
  const r = await buildCompanyNews(o);
  assert.equal(calls, 4);
  assert.equal(r.throttled, false);
  const idx = await readIndex(o.outDir);
  assert.equal(idx.cooldownUntil ?? null, null);
});

test('followed companies are searched first and capped by the priority share', async () => {
  const seen: string[] = [];
  const followed = ['AAAA', 'BBBB', 'CCCC', 'DDDD'].map((s) => ({ id: s.toLowerCase(), name: `${s} Ltd`, symbol: s, aliases: [`${s} Ltd`], status: 'WATCHLIST' }) as never);
  const o = await base({ budget: 4, followed, fetchText: async (u: string) => (seen.push(u), { status: 200, body: feed(1) }) });
  await buildCompanyNews(o);
  const idx = await readIndex(o.outDir);
  const got = Object.keys(idx.companies);
  assert.equal(got.filter((s) => ['AAAA', 'BBBB', 'CCCC', 'DDDD'].includes(s)).length, 2, 'priority is capped at half the budget');
  assert.equal((await readdir(o.outDir)).includes('index.json'), true);
  void writeFile;
});

test('only the chosen publishers are kept, newest first, capped', () => {
  const list = [
    { sourceName: 'Whatever Daily' },
    { sourceName: 'Livemint' },
    { sourceName: 'Trade Brains' },
    { sourceName: 'The Hindu' },
    { sourceName: 'NDTV Profit' },
  ];
  assert.deepEqual(keepChosenPublishers(list, 10).map((i) => i.sourceName), ['Livemint', 'The Hindu', 'NDTV Profit']);
  assert.equal(keepChosenPublishers(list, 2).length, 2);
});

// ---- second provider (Bing) ------------------------------------------------
const bingFeed = (n: number, outlet = 'Livemint', who = 'Company') =>
  `<?xml version="1.0"?><rss xmlns:News="x"><channel>${Array.from({ length: n }, (_, i) =>
    `<item><title>${who} story ${i}</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;url=${encodeURIComponent(`https://www.livemint.com/news/b${i}`)}&amp;c=1</link><description>snippet ${i}</description><pubDate>${new Date(NOW - (i + 1) * 3600e3).toUTCString()}</pubDate><News:Source>${outlet}</News:Source></item>`).join('')}</channel></rss>`;

const routed = (google: { status: number; body: string }, bing: { status: number; body: string }, calls: string[] = []) => async (url: string) => {
  const which = url.includes('bing.com') ? 'bing' : 'google';
  calls.push(which);
  if (which !== 'bing') return google;
  // a real search returns stories that name the company searched for
  const phrase = /"([^"]+)"/.exec(decodeURIComponent(new URL(url).searchParams.get('q') ?? ''))?.[1] ?? 'Company';
  return { ...bing, body: bing.body.replace(/Company story/g, `${phrase} story`) };
};

test('both providers search different companies and Bing links are unwrapped to the publisher URL', async () => {
  const calls: string[] = [];
  const o = await base({ budget: 3, providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(2) }, { status: 200, body: bingFeed(3) }, calls) });
  const r = await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'google').length, 3);
  assert.equal(calls.filter((c) => c === 'bing').length, 3);
  assert.equal(r.written, 6, 'six different companies, not the same three twice');
  const idx = await readIndex(o.outDir);
  assert.equal(Object.keys(idx.companies).length, 6);
  const bingShard = Object.entries(idx.companies).map(([, e]) => e.file);
  const urls = (await Promise.all(bingShard.map(async (f) => JSON.parse(await readFile(join(o.outDir, f), 'utf8')).items.map((i: { url: string }) => i.url)))).flat();
  assert.ok(urls.some((u: string) => u.startsWith('https://www.livemint.com/news/')), 'redirect unwrapped');
  assert.ok(!urls.some((u: string) => u.includes('bing.com')));
});

test('a Google block does not stop Bing, and each keeps its own cool-down', async () => {
  const o = await base({ budget: 3, providers: ['google', 'bing'], fetchText: routed({ status: 429, body: '' }, { status: 200, body: bingFeed(2) }) });
  const r = await buildCompanyNews(o);
  assert.equal(r.throttled, true);
  assert.equal(r.written, 3, 'Bing still wrote its three');
  const idx = await readIndex(o.outDir);
  assert.ok(idx.cooldownUntil, 'Google is cooling down');
  assert.equal(idx.providers?.bing?.cooldownUntil ?? null, null, 'Bing is not');
  const calls: string[] = [];
  await buildCompanyNews({ ...o, now: () => NOW + 3 * 3600e3, fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  assert.ok(!calls.includes('google'), 'Google stays quiet during its cool-down');
  assert.ok(calls.includes('bing'), 'Bing carries on');
});

test('a Bing block does not stop Google', async () => {
  const o = await base({ budget: 2, providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(2) }, { status: 403, body: '' }) });
  const r = await buildCompanyNews(o);
  assert.equal(r.written, 2);
  const idx = await readIndex(o.outDir);
  assert.equal(idx.cooldownUntil ?? null, null);
  assert.ok(idx.providers?.bing?.cooldownUntil);
});

test('Bing stories that do not name the company are dropped', async () => {
  const body = `<?xml version="1.0"?><rss xmlns:News="x"><channel>
    <item><title>8th Pay Commission salary hike timeline</title><link>http://www.bing.com/news/apiclick.aspx?url=${encodeURIComponent('https://www.livemint.com/a')}</link><description>government employees</description><pubDate>${new Date(NOW - 3600e3).toUTCString()}</pubDate><News:Source>Livemint</News:Source></item>
    <item><title>SYMBOLCO results beat estimates</title><link>http://www.bing.com/news/apiclick.aspx?url=${encodeURIComponent('https://www.livemint.com/b')}</link><description>x</description><pubDate>${new Date(NOW - 2 * 3600e3).toUTCString()}</pubDate><News:Source>Livemint</News:Source></item>
  </channel></rss>`;
  const kept: string[] = [];
  const o = await base({ budget: 1, providers: ['bing'], fetchText: async () => ({ status: 200, body }) });
  await buildCompanyNews(o);
  const idx = await readIndex(o.outDir);
  const sym = Object.keys(idx.companies)[0] as string;
  const shard = JSON.parse(await readFile(join(o.outDir, idx.companies[sym].file), 'utf8'));
  for (const i of shard.items) kept.push(i.headline);
  assert.ok(!kept.some((h) => /pay commission/i.test(h)), 'the unrelated story is gone');
});

test('Google and Bing have their own default budgets (20 and 50)', async () => {
  const calls: string[] = [];
  const o = await base({ providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'google').length, 20);
  assert.equal(calls.filter((c) => c === 'bing').length, 50);
});

test('onlyFollowed searches just the followed companies, not the NIFTY 500 rotation', async () => {
  const followed = [{ id: 'tcs', name: 'Tata Consultancy Services', symbol: 'TCS', aliases: ['Tata Consultancy Services'], status: 'WATCHLIST' }] as never;
  const calls: string[] = [];
  const o = await base({ followed, onlyFollowed: true, providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  const r = await buildCompanyNews(o);
  assert.deepEqual(calls, ['google'], 'one search; Bing finds nothing else due (the company was just searched)');
  assert.equal(r.written, 1);
  assert.deepEqual(Object.keys((await readIndex(o.outDir)).companies), ['TCS']);
});

const pausedIndex = (who: 'google' | 'bing') =>
  who === 'google'
    ? { cooldownUntil: new Date(NOW + 5 * 3600e3).toISOString(), strikes: 1, companies: {} }
    : { providers: { bing: { cooldownUntil: new Date(NOW + 5 * 3600e3).toISOString(), strikes: 1 } }, companies: {} };

test('failover: while Google is paused, Bing takes over its budget up to the ceiling', async () => {
  const calls: string[] = [];
  const o = await base({ providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  await writeFile(join(o.outDir, 'index.json'), JSON.stringify(pausedIndex('google')));
  await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'google').length, 0);
  assert.equal(calls.filter((c) => c === 'bing').length, 60, 'own 50 + failover, capped at 60');
});

test('failover: while Bing is paused, Google takes some of its budget but stays under its own ceiling', async () => {
  const calls: string[] = [];
  const o = await base({ providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  await writeFile(join(o.outDir, 'index.json'), JSON.stringify(pausedIndex('bing')));
  await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'bing').length, 0);
  assert.equal(calls.filter((c) => c === 'google').length, 26, 'own 20 + failover, capped at 26');
});

test('failover: searches Google did not use after a throttling signal go to Bing', async () => {
  const calls: string[] = [];
  let g = 0;
  const bingBody = bingFeed(1);
  const o = await base({
    providers: ['google', 'bing'],
    fetchText: async (url: string) => {
      if (url.includes('bing.com')) return routed({ status: 200, body: '' }, { status: 200, body: bingBody }, calls)(url);
      calls.push('google');
      return ++g === 6 ? { status: 429, body: '' } : { status: 200, body: feed(1) };
    },
  });
  await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'google').length, 6, 'Google stopped at the 6th search');
  assert.equal(calls.filter((c) => c === 'bing').length, 60, '50 own + the 14 Google left unused, capped at 60');
});

test('failover is off when a budget is given explicitly', async () => {
  const calls: string[] = [];
  const o = await base({ budget: 5, providers: ['google', 'bing'], fetchText: routed({ status: 200, body: feed(1) }, { status: 200, body: bingFeed(1) }, calls) });
  await writeFile(join(o.outDir, 'index.json'), JSON.stringify(pausedIndex('google')));
  await buildCompanyNews(o);
  assert.equal(calls.filter((c) => c === 'bing').length, 5);
});
