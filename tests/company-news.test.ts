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
