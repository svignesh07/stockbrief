const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '\u2019',
  lsquo: '\u2018',
  rdquo: '\u201d',
  ldquo: '\u201c',
  ndash: '\u2013',
  mdash: '\u2014',
  hellip: '\u2026',
  rupee: '\u20b9',
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return ENTITIES[body.toLowerCase()] ?? match;
  });
}

export function stripHtml(input: string): string {
  return decodeEntities(
    input
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

export function truncate(input: string, max: number): string {
  if (input.length <= max) return input;
  const cut = input.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd() + '\u2026';
}

/** Remove a trailing " - Publisher" / " | Publisher" suffix that aggregators add. */
export function stripPublisherSuffix(headline: string): string {
  const m = headline.match(/^(.*\S)\s+[-\u2013\u2014|]\s+([^-\u2013\u2014|]{2,45})$/);
  if (m && m[1] && m[1].split(/\s+/).length >= 3) return m[1];
  return headline;
}

/** Lower-cased, punctuation-free form used for matching. */
export function normalizeText(input: string): string {
  return decodeEntities(input)
    .toLowerCase()
    .replace(/[\u2018\u2019']/g, '')
    .replace(/[^a-z0-9%\u20b9.]+/g, ' ')
    .replace(/(?<![0-9])\.|\.(?![0-9])/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeHeadline(headline: string): string {
  return normalizeText(stripPublisherSuffix(headline));
}

export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Whole-phrase match on already-normalised text. */
export function containsPhrase(normalizedText: string, phrase: string): boolean {
  const p = normalizeText(phrase);
  if (!p) return false;
  return new RegExp(`(?:^| )${escapeRegExp(p)}(?: |$)`).test(normalizedText);
}
