import type { EventCategory, Importance, Sentiment } from '../types';

const IMPORTANCE_LABEL: Record<Importance, string> = { CRITICAL: 'Critical', HIGH: 'High', MEDIUM: 'Medium', LOW: 'Low' };
const IMPORTANCE_STYLE: Record<Importance, string> = {
  CRITICAL: 'bg-loss text-white',
  HIGH: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200',
  MEDIUM: 'bg-navy-100 text-navy-800 dark:bg-navy-500/25 dark:text-navy-100',
  LOW: 'bg-black/5 text-slate-600 dark:bg-white/10 dark:text-slate-300',
};

const SENTIMENT_LABEL: Record<Sentiment, string> = { POSITIVE: 'Positive', NEGATIVE: 'Negative', NEUTRAL: 'Neutral', MIXED: 'Mixed' };
const SENTIMENT_DOT: Record<Sentiment, string> = {
  POSITIVE: 'bg-gain',
  NEGATIVE: 'bg-loss',
  NEUTRAL: 'bg-slate-400',
  MIXED: 'bg-brass',
};

export function ImportanceBadge({ level }: { level: Importance }) {
  return (
    <span className={`chip ${IMPORTANCE_STYLE[level]}`} title="Priority from keyword rules">
      {IMPORTANCE_LABEL[level]}
    </span>
  );
}

/** Colour dot + word, so sentiment never relies on colour alone. */
export function SentimentBadge({ sentiment }: { sentiment: Sentiment }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
      <span className={`h-2 w-2 rounded-full ${SENTIMENT_DOT[sentiment]}`} aria-hidden="true" />
      {SENTIMENT_LABEL[sentiment]}
    </span>
  );
}

export function CategoryBadge({ category }: { category: EventCategory }) {
  return <span className="text-xs text-slate-500 dark:text-slate-400">{category}</span>;
}

/** Deliberately loud: demo stories must never be mistaken for real news. */
export function DemoBadge() {
  return (
    <span className="chip border border-dashed border-purple-500 bg-purple-50 font-bold tracking-wider text-purple-800 dark:bg-purple-500/15 dark:text-purple-200">
      DEMO
    </span>
  );
}

export function OfficialBadge() {
  return <span className="chip bg-navy-700 text-white dark:bg-navy-500">Official filing</span>;
}

export function HedgedBadge() {
  return (
    <span className="chip bg-amber-50 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" title="Wording suggests the claim is not confirmed">
      Unconfirmed
    </span>
  );
}
