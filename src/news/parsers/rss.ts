import type { RawNewsItem, SourceType } from '../../types';
import { decodeEntities, stripHtml, truncate } from '../../utils/text';

/**
 * Small dependency-free RSS 2.0 / Atom parser. It works in browsers and Node
 * (no DOMParser needed), so the same code serves the app and the scheduled
 * fetch script. Only headline, link, date and a SHORT snippet are kept
 * (never full article bodies).
 */

export interface ParsedFeedItem {
  title: string;
  link: string;
  description: string;
  published: string | null;
  sourceName?: string;
}

const SUMMARY_MAX = 280;

function unwrapCdata(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
}

function tagText(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(block);
  return m && m[1] !== undefined ? unwrapCdata(m[1]).trim() : '';
}

function attr(tagSource: string, name: string): string {
  const m = new RegExp(`${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i').exec(tagSource);
  return m ? decodeEntities(m[2] ?? m[3] ?? '') : '';
}

function atomLink(block: string): string {
  const links = block.match(/<link\b[^>]*>/gi) ?? [];
  let fallback = '';
  for (const l of links) {
    const href = attr(l, 'href');
    if (!href) continue;
    const rel = attr(l, 'rel');
    if (!rel || rel === 'alternate') return href;
    fallback = fallback || href;
  }
  return fallback;
}

function toIso(value: string): string | null {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}

export function parseFeed(xml: string): ParsedFeedItem[] {
  const out: ParsedFeedItem[] = [];
  const blocks = xml.match(/<(item|entry)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi) ?? [];
  for (const block of blocks) {
    const title = stripHtml(tagText(block, 'title'));
    let link = stripHtml(tagText(block, 'link'));
    if (!link || /^\s*$/.test(link)) link = atomLink(block);
    if (!link) link = stripHtml(tagText(block, 'guid'));
    const description = stripHtml(
      tagText(block, 'description') || tagText(block, 'summary') || tagText(block, 'content:encoded') || tagText(block, 'content')
    );
    const published = toIso(
      tagText(block, 'pubDate') || tagText(block, 'dc:date') || tagText(block, 'published') || tagText(block, 'updated')
    );
    const srcMatch = /<source(?:\s[^>]*)?>([\s\S]*?)<\/source>/i.exec(block);
    const sourceName = srcMatch && srcMatch[1] ? stripHtml(unwrapCdata(srcMatch[1])) : undefined;
    if (!title || !/^https?:\/\//i.test(link)) continue;
    out.push({ title, link, description, published, sourceName });
  }
  return out;
}

export interface FeedContext {
  sourceId: string;
  sourceName: string;
  sourceType: SourceType;
  hintSymbols?: string[];
}

export interface ParseResult {
  items: RawNewsItem[];
  skippedNoDate: number;
}

/** Convert parsed feed items into RawNewsItems (drops items without a valid date). */
export function feedToRaw(xml: string, ctx: FeedContext, opts: { googleNews?: boolean } = {}): ParseResult {
  const parsed = parseFeed(xml);
  const items: RawNewsItem[] = [];
  let skippedNoDate = 0;
  for (const p of parsed) {
    if (!p.published) {
      skippedNoDate++;
      continue;
    }
    let summary = p.description;
    // Google News descriptions just repeat the title as a link list.
    if (opts.googleNews || summary === p.title || summary.startsWith(p.title)) summary = '';
    items.push({
      url: p.link,
      headline: p.title,
      summary: truncate(summary, SUMMARY_MAX),
      publishedAt: p.published,
      sourceId: ctx.sourceId,
      sourceName: opts.googleNews && p.sourceName ? p.sourceName : ctx.sourceName,
      sourceType: ctx.sourceType,
      hintSymbols: ctx.hintSymbols,
    });
  }
  return { items, skippedNoDate };
}
