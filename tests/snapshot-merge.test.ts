import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeItems as mergeSnapshots } from '../src/news/merge';
import type { RawNewsItem } from '../src/types';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const H = 3600e3;
const it = (url: string, ageH: number, headline = url): RawNewsItem => ({ url, headline, summary: '', publishedAt: new Date(NOW - ageH * H).toISOString(), sourceId: 's', sourceName: 'Mint', sourceType: 'journalism' });

test('stories that scrolled off a feed are carried forward until they are 48 hours old', () => {
  const out = mergeSnapshots([it('https://a.com/old', 30), it('https://a.com/gone', 50)], [it('https://a.com/new', 1)], NOW, 48 * H, 500);
  assert.deepEqual(out.map((i) => i.url), ['https://a.com/new', 'https://a.com/old']);
});

test('a story present in both is kept once, preferring the fresh copy', () => {
  const out = mergeSnapshots([it('https://a.com/x?utm_source=rss', 5, 'old copy')], [it('https://a.com/x', 5, 'fresh copy')], NOW, 48 * H, 500);
  assert.equal(out.length, 1);
  assert.equal(out[0]?.headline, 'fresh copy');
});

test('the result is newest first and capped', () => {
  const prev = Array.from({ length: 10 }, (_, i) => it(`https://a.com/p${i}`, 10 + i));
  const out = mergeSnapshots(prev, [it('https://a.com/n', 1)], NOW, 48 * H, 5);
  assert.equal(out.length, 5);
  assert.equal(out[0]?.url, 'https://a.com/n');
  assert.ok(Date.parse(out[0]!.publishedAt) >= Date.parse(out[4]!.publishedAt));
});
