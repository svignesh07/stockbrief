import type { Company, RawNewsItem, Relevance } from '../types';
import { containsPhrase, normalizeText } from '../utils/text';

export interface CompanyMatch {
  symbols: string[];
  industrySymbols: string[];
  relevance: Relevance | null;
  /** Human-readable explanation of why the story was kept. */
  why: string[];
}

const NAME_SUFFIXES = /\b(limited|ltd|pvt|private|the)\b\.?/gi;
const TRAILING_GENERIC = /\s+(mobility|energy|industries|technologies|holdings|group|corporation)$/i;

/** Names a company may be referred to by, derived from user-visible fields. */
export function aliasesFor(company: Pick<Company, 'name' | 'aliases'>): string[] {
  const out = new Set<string>();
  const add = (s: string) => {
    const t = s.trim();
    if (t.length >= 3) out.add(t);
  };
  const base = company.name.replace(NAME_SUFFIXES, ' ').replace(/\s+/g, ' ').trim();
  add(base);
  const shorter = base.replace(TRAILING_GENERIC, '').trim();
  if (shorter !== base && shorter.split(/\s+/).length >= 2) add(shorter);
  // "Mahindra & Mahindra" is also written "Mahindra and Mahindra"; the '&' is dropped when text is normalised.
  if (base.includes('&')) add(base.replace(/\s*&\s*/g, ' and '));
  company.aliases.forEach(add);
  return [...out];
}

/** Tokens that identify the company and carry no event information. */
export function companyTokens(companies: Company[]): Set<string> {
  const tokens = new Set<string>();
  for (const c of companies) {
    for (const alias of aliasesFor(c)) {
      normalizeText(alias)
        .split(' ')
        .forEach((t) => t && tokens.add(t));
    }
    tokens.add(c.symbol.toLowerCase());
  }
  return tokens;
}

/**
 * Symbols are matched case-sensitively as upper-case tokens. Short symbols
 * (<= 5 chars) are also ordinary words (e.g. IDEA), so they must appear in an
 * explicit market context: "NSE: IDEA", "(IDEA)", "IDEA.NS" ...
 */
export function symbolMentioned(rawText: string, symbol: string): boolean {
  const sym = symbol.toUpperCase();
  const esc = sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // A ticker containing '&' (M&M, M&MFIN, GMRP&UI) is never an ordinary word, so no market context is needed.
  if (sym.length <= 5 && !sym.includes('&')) {
    const ctx = new RegExp(`(?:\\b(?:NSE|BSE)\\s*[:\\-]?\\s*${esc}\\b)|(?:\\(\\s*${esc}\\s*\\))|(?:\\b${esc}\\.(?:NS|BO)\\b)`);
    return ctx.test(rawText);
  }
  return new RegExp(`(?<![A-Za-z0-9])${esc}(?![A-Za-z0-9])`).test(rawText);
}

export function matchCompanies(item: Pick<RawNewsItem, 'headline' | 'summary' | 'hintSymbols'>, companies: Company[]): CompanyMatch {
  const raw = `${item.headline} ${item.summary}`;
  const normalized = normalizeText(raw);
  const normalizedHeadline = normalizeText(item.headline);
  const symbols: string[] = [];
  const industrySymbols: string[] = [];
  const why: string[] = [];

  for (const c of companies) {
    const nameHit = aliasesFor(c).find((a) => containsPhrase(normalized, a));
    const symbolHit = symbolMentioned(raw, c.symbol);
    const hinted = item.hintSymbols?.includes(c.symbol) ?? false;
    if (nameHit || symbolHit || hinted) {
      symbols.push(c.symbol);
      if (nameHit) {
        const inHeadline = containsPhrase(normalizedHeadline, nameHit);
        why.push(`${c.symbol}: name "${nameHit}" found in ${inHeadline ? 'headline' : 'summary'}`);
      } else if (symbolHit) {
        why.push(`${c.symbol}: ticker mentioned`);
      } else {
        why.push(`${c.symbol}: returned by an exact-phrase company search`);
      }
      continue;
    }
    const kw = c.industryKeywords.find((k) => containsPhrase(normalizedHeadline, k));
    if (kw) {
      industrySymbols.push(c.symbol);
      why.push(`${c.symbol}: sector keyword "${kw}" in headline`);
    }
  }

  return {
    symbols,
    industrySymbols,
    relevance: symbols.length ? 'direct' : industrySymbols.length ? 'industry' : null,
    why,
  };
}
