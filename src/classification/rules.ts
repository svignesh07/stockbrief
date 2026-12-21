import type { EventCategory, Importance, NewsItem, Relevance, Sentiment, SourceType } from '../types';
import { IMPORTANCE_LEVELS } from '../types';
import { normalizeText } from '../utils/text';

/**
 * TRANSPARENT RULE-BASED CLASSIFIER.
 *
 * This is keyword/regex matching, not machine learning and not "AI". It is
 * deliberately simple so that every label can be explained, and every
 * explanation is returned in `reasons`. It can and will be wrong on sarcasm,
 * negation, unusual phrasing and anything not covered by the patterns below.
 */

interface CategoryRule {
  category: EventCategory;
  importance: Importance;
  pattern: RegExp;
  rationale: string;
  /** Optional stronger pattern that raises the rule to CRITICAL. */
  critical?: RegExp;
}

// Patterns run on normalised text (lower-case, punctuation removed).
const RULES: CategoryRule[] = [
  {
    category: 'Fraud',
    importance: 'CRITICAL',
    pattern: /\b(fraud|fraudulent|scam|embezzl\w*|misappropriat\w*|money laundering|ponzi|forg(?:ed|ery)|siphon\w*|diversion of funds)\b/,
    rationale: 'allegations of fraud or fund diversion can damage trust, trigger probes and hit earnings',
  },
  {
    category: 'Cybersecurity',
    importance: 'CRITICAL',
    pattern: /\b(cyber ?attack\w*|cyber ?security|cyber incident|data breach|ransomware|hack(?:ed|ing|ers?)?|malware|phishing|security breach|data leak|systems? outage|service disruption)\b/,
    rationale: 'security incidents can disrupt operations and customers and attract regulator attention',
  },
  {
    category: 'Regulatory action',
    importance: 'HIGH',
    pattern: /\b(sebi|rbi|reserve bank|irdai|cci|competition commission|trai|dot)\b.*\b(penalt\w*|fine[sd]?|ban(?:s|ned)?|restrict\w*|prohibit\w*|show cause|cancel\w*|curb\w*|directions?|order(?:s|ed)?|probe|investigat\w*|notice|action)\b|\b(penalty imposed|monetary penalty|show cause notice|prompt corrective action|pca framework|debarred|barred from|licen[cs]e (?:cancel\w*|suspen\w*|revok\w*)|trading (?:halt|suspen\w*)|surveillance measure|asm framework|gsm framework|enforcement directorate|income tax raid|gst notice)\b/,
    critical: /\b(penalty imposed|monetary penalty|prompt corrective action|pca framework|debarred|barred from|licen[cs]e (?:cancel\w*|suspen\w*|revok\w*)|trading (?:halt|suspen\w*)|enforcement directorate|ban(?:s|ned)? )\b/,
    rationale: 'regulatory action can restrict business, impose costs or signal wider compliance problems',
  },
  {
    category: 'Financial results',
    importance: 'HIGH',
    pattern: /\b(q[1-4](?: ?fy ?\d{2,4})?|quarterly results?|quarter(?:ly)? (?:results?|earnings|numbers)|results?|earnings|net profit|net loss|nii|net interest income|ebitda|h1 ?fy ?\d{2}|h2 ?fy ?\d{2}|half[- ]year(?:ly)?|full[- ]year|fy ?\d{2,4}|pat|profit after tax|gross npa|asset quality)\b/,
    rationale: 'reported results are the main scheduled input to how a business is valued',
  },
  {
    category: 'Debt',
    importance: 'HIGH',
    pattern: /\b(debt|borrowings?|restructur\w*|default\w*|insolvenc\w*|insolvent|nclt|agr dues?|adjusted gross revenue|moratorium|bad loans?|npas?|gross npa|net npa|stressed assets?|credit rating|downgrade[sd]?|rating (?:cut|action|downgrade|upgrade)|upgrade[sd]? (?:rating|to)|bonds?|debentures?|ncds?|repay\w*|dues|liabilit\w*|debt[- ]to[- ]equity|interest burden)\b/,
    critical: /\b(default\w*|insolvenc\w*|insolvent|nclt|moratorium|going concern)\b/,
    rationale: 'debt and repayment news bears on solvency, interest costs and the risk of dilution',
  },
  {
    category: 'Fundraising',
    importance: 'HIGH',
    pattern: /\b(qip|rights issue|fund ?rais\w*|raises? (?:rs|inr|usd)?\s?[\d,.]+ ?(?:crore|cr|million|billion|mn|bn)?|to raise|ipo|fpo|ofs|offer for sale|preferential (?:issue|allotment)|private placement|equity infusion|capital infusion|anchor investors?|stake sale|funding round|raises? funds?|fundraise)\b/,
    rationale: 'fundraising changes the balance sheet and can dilute existing shareholders',
  },
  {
    category: 'Litigation',
    importance: 'HIGH',
    pattern: /\b(court|high court|supreme court|tribunal|nclat|lawsuit|litigation|petition|verdict|ruling|sued|appeal\w*|writ|arbitration)\b/,
    rationale: 'court and tribunal outcomes can create liabilities or remove uncertainty',
  },
  {
    category: 'Management changes',
    importance: 'MEDIUM',
    pattern: /\b(ceo|md|managing director|chairman|chairperson|cfo|cto|coo|chief (?:executive|financial|operating|technology)|key managerial|executive director)\b.*\b(resign\w*|appoint\w*|steps? down|quits?|names?|elevat\w*|succession|takes? charge|exits?|replace\w*|extension|tenure)\b|\b(resign\w*|appoint\w*|steps? down|quits?|succession|new (?:ceo|md|cfo|chairman))\b.*\b(ceo|md|managing director|chairman|cfo|cto|coo|director)\b/,
    critical: undefined,
    rationale: 'leadership changes can alter strategy and execution risk',
  },
  {
    category: 'Corporate governance',
    importance: 'MEDIUM',
    pattern: /\b(board|auditors?|audit qualification|qualified (?:opinion|audit)|related[- ]party|whistleblow\w*|promoter (?:pledge|stake|holding|selling)|insider trading|governance|independent directors?|agm|egm|shareholder (?:vote|meeting|approval))\b/,
    rationale: 'governance events show how well shareholder interests are protected',
  },
  {
    category: 'Corporate actions',
    importance: 'MEDIUM',
    pattern: /\b(dividend|bonus (?:issue|shares?)|stock split|sub-?division|buy-?back|record date|ex-?date|demerger|merger|amalgamation|acquisition|acquires?|divest\w*|spin-?off|delist\w*|stake (?:buy|purchase))\b/,
    rationale: 'corporate actions change the share count, payouts or business perimeter',
  },
  {
    category: 'Product launches',
    importance: 'MEDIUM',
    pattern: /\b(launch(?:es|ed)?|unveil\w*|introduc\w*|rolls? out|new (?:model|scooter|product|app|service|variant|plan|plans)|debuts?)\b/,
    rationale: 'launches can open new revenue but also add cost and execution risk',
  },
  {
    category: 'Market share',
    importance: 'MEDIUM',
    pattern: /\b(market share|registrations?|vahan|units sold|deliveries|dispatches|subscriber (?:base|additions?|losses|loss)|arpu|sales (?:rise|rises|fall|falls|jump|jumps|drop|drops|volumes?)|monthly sales)\b/,
    rationale: 'volume and share data are leading indicators of demand versus competitors',
  },
  {
    category: 'Competition',
    importance: 'MEDIUM',
    pattern: /\b(rivals?|competit\w*|price war|takes? on|overtakes?|market leader|leadership position)\b/,
    rationale: 'competitive moves can pressure pricing and market share',
  },
  {
    category: 'Revenue',
    importance: 'MEDIUM',
    pattern: /\b(revenues?|sales|turnover|order book|order win|orders?)\b/,
    rationale: 'revenue changes show whether demand for the business is growing',
  },
  {
    category: 'Profitability',
    importance: 'MEDIUM',
    pattern: /\b(profit\w*|loss(?:es)?|margins?|cash burn|break-?even|ebitda)\b/,
    rationale: 'profitability shows whether the business can fund itself',
  },
  {
    category: 'Industry developments',
    importance: 'MEDIUM',
    pattern: /\b(electric vehicles?|ev policy|ev subsidy|fame|pm e-?drive|subsidy|spectrum|tariffs?|policy|repo rate|monetary policy|psu banks?|public sector banks?|banking sector|telecom (?:sector|operators)|industry)\b/,
    rationale: 'sector and policy changes affect every company in the industry',
  },
];

const GENERAL_RULE = { category: 'General' as EventCategory, importance: 'LOW' as Importance };

const POSITIVE: Array<[RegExp, string]> = [
  [/\b(profit (?:rises?|jumps?|surges?|climbs?|grows?|up)|rises? in profit|net profit (?:up|rises?|jumps?|grows?))\b/, 'profit up'],
  [/\b(narrow(?:s|ed)? (?:its )?loss|loss narrow\w*|loss (?:shrinks?|reduces?|declines?)|turn(?:s|ed)? profitable|turnaround|returns? to profit)\b/, 'loss narrowing/turnaround'],
  [/\b(record|beats?|surges?|jumps?|soars?|rallies|rally|upgrade[sd]?|outperform\w*|strong(?:er)?|growth|grows?|expands?|expansion|wins?|bags?|secures?|approval|approved|clears?|cleared|relief|improv\w*|boost\w*|raises? guidance|rise[sn]?|gains?|higher)\b/, 'growth/improvement wording'],
  [/\b(dividend|buy-?back|order win|new orders?)\b/, 'shareholder-friendly action'],
];

const NEGATIVE: Array<[RegExp, string]> = [
  [/\b(widen(?:s|ed)? (?:its )?loss|loss widen\w*|net loss|posts? loss|reports? loss|loss(?:es)? (?:rise|rises|grow|grows|mount))\b/, 'loss widening'],
  [/\b(fraud\w*|scam|breach|hack(?:ed|ing)?|cyber ?attack\w*|ransomware|malware|outage|disruption|penalt\w*|fined?|ban(?:s|ned)?|probe|raid|default\w*|insolven\w*|downgrade[sd]?|resign\w*|quits?|steps? down|recall\w*|delay\w*|concern\w*|weak(?:er|ens)?|shortfall|dues|lawsuit|sued|show cause|barred|debarred|suspend\w*|slump\w*|plunge[sd]?|tumble[sd]?|crash\w*|falls?|fell|drops?|dropped|declines?|declined|dips?|slips?|slides?|cuts?|miss(?:es|ed)?|layoffs?|strike|losses|loss|pressure|risk|warns?|warning|trouble|stress\w*)\b/, 'adverse wording'],
];

const HEDGE = /\b(reportedly|rumou?rs?|sources? (?:said|say|told)|people familiar|unconfirmed|alleged(?:ly)?|may|could|might|likely|plans? to|set to|in talks|considering|expected to|speculation|claims?)\b/;

const RANK: Record<Importance, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export function maxImportance(a: Importance, b: Importance): Importance {
  return RANK[a] <= RANK[b] ? a : b;
}
export function minImportance(a: Importance, b: Importance): Importance {
  return RANK[a] >= RANK[b] ? a : b;
}
export function bump(level: Importance, steps: number): Importance {
  const idx = Math.max(0, RANK[level] - steps);
  return IMPORTANCE_LEVELS[idx] ?? level;
}

export interface Classification {
  importance: Importance;
  sentiment: Sentiment;
  category: EventCategory;
  reasons: string[];
  hedged: boolean;
}

function firstMatch(re: RegExp, text: string): string | null {
  const m = re.exec(text);
  return m ? m[0].trim() : null;
}

export function classify(
  input: { headline: string; summary: string; sourceType: SourceType },
  relevance: Relevance
): Classification {
  const text = normalizeText(`${input.headline}. ${input.summary}`);
  const headlineText = normalizeText(input.headline);
  const reasons: string[] = [];

  // --- Category + base importance -----------------------------------------
  let best: { rule: CategoryRule; importance: Importance; hit: string } | null = null;
  for (const rule of RULES) {
    // Headline hits are more reliable than summary hits; require the headline
    // for weak, generic categories so a stray word in a summary can't promote a story.
    const generic = rule.category === 'Revenue' || rule.category === 'Profitability' || rule.category === 'Competition';
    const haystack = generic ? headlineText : text;
    const hit = firstMatch(rule.pattern, haystack);
    if (!hit) continue;
    let importance = rule.importance;
    if (rule.critical && firstMatch(rule.critical, haystack)) importance = 'CRITICAL';
    if (!best || RANK[importance] < RANK[best.importance]) best = { rule, importance, hit };
  }

  let category: EventCategory = GENERAL_RULE.category;
  let importance: Importance = GENERAL_RULE.importance;
  if (best) {
    category = best.rule.category;
    importance = best.importance;
    reasons.push(
      `Category "${category}" - matched "${best.hit}". Priority ${importance}: ${best.rule.rationale}.`
    );
  } else {
    reasons.push('No category keyword matched, so the story is filed as General with LOW priority.');
  }

  // --- Source-type adjustment ---------------------------------------------
  if (input.sourceType === 'official' && importance === 'LOW') {
    importance = 'MEDIUM';
    reasons.push('Raised LOW -> MEDIUM because it is an official disclosure (companies and regulators publish these deliberately).');
  }

  // --- Relevance cap ------------------------------------------------------
  if (relevance === 'industry' && RANK[importance] < RANK.MEDIUM) {
    importance = 'MEDIUM';
    reasons.push('Capped at MEDIUM because this is sector news that does not name your company (it would otherwise rank higher).');
  }

  // --- Sentiment ----------------------------------------------------------
  let pos = 0;
  let neg = 0;
  const posHits: string[] = [];
  const negHits: string[] = [];
  const headlineAndSummary = text;
  const turnaround = POSITIVE[1]?.[0] ? POSITIVE[1][0].test(headlineAndSummary) : false;
  for (const [re, label] of POSITIVE) {
    const m = firstMatch(re, headlineAndSummary);
    if (m) {
      pos += 1;
      posHits.push(`"${m}" (${label})`);
    }
  }
  for (const [re, label] of NEGATIVE) {
    // "narrows loss" is good news; don't also count the word "loss" as bad.
    const scanText = turnaround ? headlineAndSummary.replace(/narrow(?:s|ed)? (?:its )?loss|loss narrow\w*|loss (?:shrinks?|reduces?|declines?)/g, ' ') : headlineAndSummary;
    const m = firstMatch(re, scanText);
    if (m) {
      neg += 1;
      negHits.push(`"${m}" (${label})`);
    }
  }

  let sentiment: Sentiment;
  if (pos > 0 && neg > 0) sentiment = 'MIXED';
  else if (pos > 0) sentiment = 'POSITIVE';
  else if (neg > 0) sentiment = 'NEGATIVE';
  else sentiment = 'NEUTRAL';

  if (sentiment === 'MIXED') reasons.push(`Sentiment MIXED: positive cues ${posHits.join(', ')} and negative cues ${negHits.join(', ')}.`);
  else if (sentiment === 'POSITIVE') reasons.push(`Sentiment POSITIVE: ${posHits.join(', ')}.`);
  else if (sentiment === 'NEGATIVE') reasons.push(`Sentiment NEGATIVE: ${negHits.join(', ')}.`);
  else reasons.push('Sentiment NEUTRAL: no clearly positive or negative wording found.');

  // Category priors: some events are adverse by nature, fundraising cuts both ways.
  if ((category === 'Fraud' || category === 'Cybersecurity') && sentiment !== 'NEGATIVE') {
    sentiment = sentiment === 'POSITIVE' ? 'MIXED' : 'NEGATIVE';
    reasons.push(`Sentiment adjusted to ${sentiment}: ${category.toLowerCase()} events are adverse by nature.`);
  }
  if (category === 'Fundraising' && sentiment === 'NEUTRAL') {
    sentiment = 'MIXED';
    reasons.push('Sentiment set to MIXED: fundraising can improve liquidity but may dilute existing shareholders.');
  }

  const hedged = HEDGE.test(text);
  if (hedged) reasons.push('Wording is hedged (e.g. "reportedly", "may", "sources said") - treat as unconfirmed.');

  return { importance, sentiment, category, reasons, hedged };
}

export function classifyItem(
  raw: Omit<NewsItem, 'importance' | 'sentiment' | 'category' | 'reasons' | 'hedged'>
): NewsItem {
  const c = classify(raw, raw.relevance);
  return { ...raw, ...c };
}
