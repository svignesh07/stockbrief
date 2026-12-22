import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSnapshot } from '../scripts/fetch-news';
import { FRESH_QUERIES, freshNewsUrl } from '../src/news/adapters';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const rss = (items: Array<{ title: string; url: string; ageMin: number; outlet: string; desc?: string }>) =>
  `<?xml version="1.0"?><rss><channel>${items
    .map(
      (i) =>
        `<item><title>${i.title}</title><link>${i.url}</link><pubDate>${new Date(NOW - i.ageMin * 60000).toUTCString()}</pubDate><description>${i.desc ?? 'A long summary of the story.'}</description><source url="https://x.test">${i.outlet}</source></item>`
    )
    .join('')}</channel></rss>`;

const FRESH = rss([
  { title: 'Fresh market story - Economic Times', url: 'https://news.test/fresh', ageMin: 8, outlet: 'Economic Times' },
  { title: 'Unchosen outlet story - Some Blog', url: 'https://news.test/blog', ageMin: 5, outlet: 'Some Blog' },
]);
const EMPTY = rss([]);

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'headlines-'));
  return { dir, out: join(dir, 'news-feed.json'), index: join(dir, 'index.json') };
}
const common = (calls: string[], failFresh?: string) => ({
  log: false,
  now: () => NOW,
  sleep: async () => {},
  fetchText: async (url: string) => {
    calls.push(url);
    if (url.includes('news.google.com')) {
      if (failFresh) throw new Error(failFresh);
      return FRESH;
    }
    return EMPTY;
  },
});
const read = async (f: string) => JSON.parse(await readFile(f, 'utf8')) as { items: Array<{ headline: string; summary: string; url: string; sourceName: string }>; freshPausedUntil: string | null; sources: Array<{ id: string; ok: boolean; error?: string }> };

test('the last-hour searches add fresh headlines from the chosen publishers, with the summary dropped and the link kept', async () => {
  const { out, index } = await setup();
  const calls: string[] = [];
  await buildSnapshot({ ...common(calls), outFile: out, newsIndexFile: index });
  assert.equal(calls.filter((u) => u.includes('news.google.com')).length, FRESH_QUERIES.length);
  assert.ok(calls.includes(freshNewsUrl(FRESH_QUERIES[0])));
  const file = await read(out);
  const fresh = file.items.find((i) => i.url === 'https://news.test/fresh');
  assert.ok(fresh, 'the Economic Times story is kept');
  assert.equal(fresh?.summary, '');
  assert.equal(fresh?.url, 'https://news.test/fresh');
  assert.ok(!file.items.some((i) => i.url === 'https://news.test/blog'), 'an unchosen publisher is dropped');
  assert.ok(file.items.every((i) => i.summary === ''), 'no item keeps summary text');
});

test('a throttling answer stops the searches and pauses them for two hours', async () => {
  const { out, index } = await setup();
  const calls: string[] = [];
  await buildSnapshot({ ...common(calls, 'HTTP 429 from news.google.com'), outFile: out, newsIndexFile: index });
  assert.equal(calls.filter((u) => u.includes('news.google.com')).length, 1, 'stops at the first throttling answer');
  const file = await read(out);
  assert.equal(file.freshPausedUntil, new Date(NOW + 2 * 3600e3).toISOString());

  // the next run, 30 minutes later, does not search at all
  const later: string[] = [];
  await buildSnapshot({ ...common(later), now: () => NOW + 30 * 60000, outFile: out, newsIndexFile: index });
  assert.equal(later.filter((u) => u.includes('news.google.com')).length, 0);
  assert.match((await read(out)).sources.find((s) => s.id === 'gnews-fresh')?.error ?? '', /paused/);

  // after the pause, it searches again
  const after: string[] = [];
  await buildSnapshot({ ...common(after), now: () => NOW + 3 * 3600e3, outFile: out, newsIndexFile: index });
  assert.equal(after.filter((u) => u.includes('news.google.com')).length, FRESH_QUERIES.length);
});

test('the searches are skipped while the company-news job has Google cooling down', async () => {
  const { out, index } = await setup();
  await writeFile(index, JSON.stringify({ cooldownUntil: new Date(NOW + 3600e3).toISOString() }));
  const calls: string[] = [];
  await buildSnapshot({ ...common(calls), outFile: out, newsIndexFile: index });
  assert.equal(calls.filter((u) => u.includes('news.google.com')).length, 0);
  assert.match((await read(out)).sources.find((s) => s.id === 'gnews-fresh')?.error ?? '', /cooling down/);
});

test('stories from earlier runs are carried forward, and old ones fall off after 48 hours', async () => {
  const { out, index } = await setup();
  const old = (url: string, ageH: number) => ({ url, headline: url, summary: 'old summary', publishedAt: new Date(NOW - ageH * 3600e3).toISOString(), sourceId: 'et-markets', sourceName: 'Economic Times', sourceType: 'journalism' });
  await writeFile(out, JSON.stringify({ generatedAt: new Date(NOW - 3600e3).toISOString(), items: [old('https://news.test/keep', 20), old('https://news.test/drop', 60)] }));
  await buildSnapshot({ ...common([]), outFile: out, newsIndexFile: index, fresh: false });
  const file = await read(out);
  assert.ok(file.items.some((i) => i.url === 'https://news.test/keep'));
  assert.ok(!file.items.some((i) => i.url === 'https://news.test/drop'));
  assert.equal(file.items.find((i) => i.url === 'https://news.test/keep')?.summary, '', 'carried-forward items lose their summary too');
});
