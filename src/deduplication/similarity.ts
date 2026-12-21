import { normalizeHeadline } from '../utils/text';

const STOPWORDS = new Set(
  (
    'a an the of in on at to for from by with and or but as is are was were be been being it its this that these those ' +
    'after before over under into onto than then also amid per via will would shall has have had having not no new ' +
    'says said say report reports reported reportedly news update updates live latest today stock stocks share shares ' +
    'price prices india indian nse bse ltd limited rs crore cr lakh what why how when know check key big top ' +
    'here about up down out off all more most may could'
  ).split(' ')
);

/** Collapse common synonyms so "profit rises" and "profit jumps" compare equal. */
const SYNONYMS: Record<string, string> = {
  rises: 'rise',
  rose: 'rise',
  jumps: 'rise',
  jumped: 'rise',
  surges: 'rise',
  surged: 'rise',
  climbs: 'rise',
  grows: 'rise',
  soars: 'rise',
  gains: 'rise',
  falls: 'fall',
  fell: 'fall',
  drops: 'fall',
  dropped: 'fall',
  slumps: 'fall',
  slumped: 'fall',
  declines: 'fall',
  declined: 'fall',
  dips: 'fall',
  plunges: 'fall',
  tumbles: 'fall',
  cyberattack: 'cyber',
  cyberattacks: 'cyber',
  cybersecurity: 'cyber',
  hacked: 'cyber',
  hack: 'cyber',
  breach: 'cyber',
  incident: 'incident',
  incidents: 'incident',
  disrupted: 'disrupt',
  disruption: 'disrupt',
  disrupts: 'disrupt',
  outage: 'disrupt',
  earnings: 'results',
  result: 'results',
  profits: 'profit',
  losses: 'loss',
  raises: 'raise',
  raised: 'raise',
  raising: 'raise',
  funding: 'raise',
  fundraise: 'raise',
  launches: 'launch',
  launched: 'launch',
  unveils: 'launch',
  unveiled: 'launch',
  registrations: 'registration',
  announces: 'announce',
  announced: 'announce',
  posts: 'post',
};

function stem(token: string): string {
  const syn = SYNONYMS[token];
  if (syn) return syn;
  if (token.length > 4 && token.endsWith('ies')) return token.slice(0, -3) + 'y';
  if (token.length > 3 && token.endsWith('s') && !token.endsWith('ss')) return token.slice(0, -1);
  return token;
}

/** Content tokens of a headline (stop-words removed, synonyms collapsed). */
export function tokenize(headline: string): string[] {
  const out: string[] = [];
  for (const raw of normalizeHeadline(headline).split(' ')) {
    if (!raw || STOPWORDS.has(raw)) continue;
    const t = stem(raw);
    if (!STOPWORDS.has(t) && t.length > 0) out.push(t);
  }
  return [...new Set(out)];
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

/** Share of the smaller set that appears in the larger one. */
export function containment(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / Math.min(a.size, b.size);
}

/** Quarter / fiscal-year tokens ("q2", "fy26") that distinguish reporting periods. */
export function periodTokens(tokens: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) if (/^(q[1-4]|h[12]|fy\d{2,4}|fy)$/.test(t)) out.add(t);
  return out;
}

/** Numeric figures ("12%", "250", "93.83"), which differ between different reports. */
export function numericTokens(tokens: readonly string[]): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) if (/^\d[\d.]*%?$/.test(t)) out.add(t);
  return out;
}

export function setsDisjoint(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const t of a) if (b.has(t)) return false;
  return true;
}
