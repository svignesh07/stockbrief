import type { Company, EventCategory, NewsEvent } from '../types';

/**
 * Investment-impact explanation. Everything here is a GENERIC TEMPLATE chosen
 * by event category. It is not company-specific analysis, not a forecast and
 * not advice. The UI labels it "System-generated interpretation".
 */
interface Template {
  why: string;
  positives: string[];
  negatives: string[];
  monitor: string[];
  /** Does this kind of event commonly bear on a long-term thesis? */
  thesisRelevant: boolean;
}

const T: Record<EventCategory, Template> = {
  'Financial results': {
    why: 'Results show whether sales, margins and asset quality are moving the way the business case assumes.',
    positives: ['Growth ahead of expectations can support the earnings outlook.', 'Improving margins or asset quality can strengthen the thesis.'],
    negatives: ['Misses on revenue, margins or asset quality can weaken the earnings outlook.', 'One-off gains can flatter a quarter without improving the underlying business.'],
    monitor: ['The official results filing and investor presentation', 'Management commentary and guidance', 'Trend versus previous quarters, not one quarter alone'],
    thesisRelevant: true,
  },
  Revenue: {
    why: 'Revenue trends indicate whether demand for the product or service is growing.',
    positives: ['Sustained growth can indicate share gains or a growing market.'],
    negatives: ['Falling sales can signal weaker demand or pricing pressure.'],
    monitor: ['Whether growth is volume- or price-led', 'Next reported quarter'],
    thesisRelevant: false,
  },
  Profitability: {
    why: 'Profitability shows whether the business can fund itself without outside capital.',
    positives: ['Narrowing losses or rising margins reduce the need to raise capital.'],
    negatives: ['Persistent losses can force fundraising that dilutes existing holders.'],
    monitor: ['Operating margin trend', 'Cash balance and burn rate'],
    thesisRelevant: true,
  },
  Debt: {
    why: 'Debt, dues and ratings affect interest costs, flexibility and the risk of dilution or distress.',
    positives: ['Repayment, restructuring relief or a rating upgrade can reduce financial risk.'],
    negatives: ['Rising dues, downgrades or missed payments can increase solvency risk and dilution.'],
    monitor: ['Repayment schedule and any government or lender relief', 'Interest cover', 'Rating agency actions'],
    thesisRelevant: true,
  },
  Fundraising: {
    why: 'Raising capital changes the balance sheet and may change your percentage ownership.',
    positives: ['Fresh capital can fund growth or repay debt.'],
    negatives: ['New shares can dilute existing holders; pricing and use of funds matter.'],
    monitor: ['Issue size, price and discount', 'Stated use of proceeds', 'Who is subscribing'],
    thesisRelevant: true,
  },
  'Corporate governance': {
    why: 'Governance events show how well shareholder interests are protected.',
    positives: ['Independent oversight and transparent disclosure support trust.'],
    negatives: ['Auditor exits, related-party dealings or board conflict can signal control weaknesses.'],
    monitor: ['Official filings that give the reasons', 'Follow-up disclosures'],
    thesisRelevant: true,
  },
  'Regulatory action': {
    why: 'Regulatory orders can restrict activities, impose costs or signal wider compliance issues.',
    positives: ['A closed matter or a modest penalty can remove an overhang.'],
    negatives: ['Restrictions, large penalties or repeat findings can hurt operations and reputation.'],
    monitor: ['The regulator\u2019s own order or press release', 'Whether business activity is restricted', 'Company response'],
    thesisRelevant: true,
  },
  Fraud: {
    why: 'Fraud allegations can damage trust, trigger investigations and lead to financial losses.',
    positives: ['Early detection and recovery of funds can limit the damage.'],
    negatives: ['Losses, investigations and reputational harm can follow.'],
    monitor: ['Official statements and regulatory filings', 'Estimated financial impact', 'Any management or control changes'],
    thesisRelevant: true,
  },
  Cybersecurity: {
    why: 'Security incidents can interrupt services, expose customer data and attract regulator attention.',
    positives: ['A quick, transparent response and limited impact can contain the damage.'],
    negatives: ['Service disruption, data exposure and penalties can follow.'],
    monitor: ['The company\u2019s official disclosure', 'Whether customer data or money was affected', 'Regulator follow-up'],
    thesisRelevant: true,
  },
  Litigation: {
    why: 'Court outcomes can create or remove liabilities and uncertainty.',
    positives: ['A favourable ruling can remove an overhang.'],
    negatives: ['An adverse ruling can create liabilities or restrict operations.'],
    monitor: ['Next hearing date', 'Size of the claim relative to the company'],
    thesisRelevant: true,
  },
  'Management changes': {
    why: 'Leadership changes can alter strategy and execution risk.',
    positives: ['A credible successor or planned transition can be neutral to positive.'],
    negatives: ['Abrupt exits can signal disagreements or problems.'],
    monitor: ['Stated reason for the change', 'Track record of the incoming leader'],
    thesisRelevant: true,
  },
  'Product launches': {
    why: 'Launches can open new revenue but also add cost and execution risk.',
    positives: ['A well-received product can add revenue and share.'],
    negatives: ['Launch costs or poor reception can weigh on margins.'],
    monitor: ['Early demand, pricing and reviews', 'Production or delivery constraints'],
    thesisRelevant: false,
  },
  'Market share': {
    why: 'Volume and share data are early indicators of demand relative to competitors.',
    positives: ['Rising share or registrations suggest products are winning customers.'],
    negatives: ['Falling share suggests rivals are gaining.'],
    monitor: ['Monthly data trend versus peers', 'Whether growth is sustained'],
    thesisRelevant: false,
  },
  Competition: {
    why: 'Competitive moves can pressure pricing and market share.',
    positives: ['A healthy market can grow the category for everyone.'],
    negatives: ['Price cuts or strong rival products can squeeze margins.'],
    monitor: ['Rival pricing and launches'],
    thesisRelevant: false,
  },
  'Industry developments': {
    why: 'Sector and policy changes affect every company in the industry, not only yours.',
    positives: ['Supportive policy or demand can lift the whole sector.'],
    negatives: ['Adverse policy or pricing can affect the whole sector.'],
    monitor: ['Official policy text', 'How peers are affected'],
    thesisRelevant: false,
  },
  'Corporate actions': {
    why: 'Corporate actions change the share count, payouts or the business perimeter.',
    positives: ['Dividends or buy-backs return cash to holders.'],
    negatives: ['Acquisitions or restructurings can add risk or dilute value.'],
    monitor: ['Record dates and ratios in the official notice', 'Terms of any deal'],
    thesisRelevant: false,
  },
  General: {
    why: 'No specific investment-relevant event type was detected.',
    positives: [],
    negatives: [],
    monitor: ['Whether more detailed reports follow'],
    thesisRelevant: false,
  },
};

export interface ImpactExplanation {
  /** Only populated for official disclosures. */
  verifiedFacts: string[];
  /** What outlets reported. Treat as claims until confirmed by an official source. */
  mediaReported: string[];
  /** Generated by fixed templates. */
  interpretation: {
    why: string;
    positives: string[];
    negatives: string[];
    monitor: string[];
    thesisNote: string;
  };
}

export function explainImpact(event: NewsEvent, companies: Company[]): ImpactExplanation {
  const t = T[event.category];
  const verifiedFacts: string[] = [];
  const mediaReported: string[] = [];

  for (const item of event.items) {
    if (item.sourceType === 'official') {
      verifiedFacts.push(`${item.sourceName} published: \u201c${item.headline}\u201d`);
    } else {
      const hedge = item.hedged ? ' (hedged wording - unconfirmed)' : '';
      mediaReported.push(`${item.sourceName} reported: \u201c${item.headline}\u201d${hedge}`);
    }
  }
  if (!event.hasOfficial && !event.demo) {
    mediaReported.push('No official disclosure was found for this event. Check the company\u2019s exchange filings before relying on it.');
  }

  const affected = companies.filter((c) => event.symbols.includes(c.symbol));
  const withThesis = affected.filter((c) => c.thesis.trim());
  let thesisNote: string;
  if (event.relevance === 'industry') {
    thesisNote = 'Sector-level news. It affects your thesis only if the thesis depends on this industry trend.';
  } else if (t.thesisRelevant) {
    thesisNote = withThesis.length
      ? `This kind of event can bear on a long-term thesis. Re-read your thesis for ${withThesis.map((c) => c.symbol).join(', ')} and ask whether it still holds.`
      : 'This kind of event can bear on a long-term thesis. You have not written a thesis for this company yet - adding one makes it easier to judge.';
  } else {
    thesisNote = 'Usually not thesis-changing on its own; watch whether it becomes a trend.';
  }

  return {
    verifiedFacts,
    mediaReported,
    interpretation: { why: t.why, positives: t.positives, negatives: t.negatives, monitor: t.monitor, thesisNote },
  };
}
