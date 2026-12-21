import { useState } from 'react';
import type { NewsEvent } from '../types';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { explainImpact } from '../classification/impact';
import { formatDateTime, timeAgo } from '../utils/format';
import { CategoryBadge, DemoBadge, HedgedBadge, ImportanceBadge, OfficialBadge, SentimentBadge } from './Badges';
import { Bookmark, ChevronDown, ExternalLink, Eye } from './icons';
import { CompanyLogo } from './CompanyLogo';

function ImpactPanel({ event }: { event: NewsEvent }) {
  const { state } = useApp();
  const x = explainImpact(event, state.companies);
  const i = x.interpretation;
  return (
    <div className="mt-3 space-y-3 text-sm">
      <section aria-label="What happened">
        <h4 className="mb-1 text-sm font-semibold">What happened</h4>
        <div className="rounded-xl border border-green-200 bg-green-50/60 p-3 dark:border-green-900 dark:bg-green-950/30">
          <div className="mb-1 text-xs font-semibold text-green-800 dark:text-green-300">Verified facts (official sources only)</div>
          {x.verifiedFacts.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {x.verifiedFacts.map((f, n) => (
                <li key={n}>{f}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">None - no official disclosure is attached to this event.</p>
          )}
        </div>
        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900 dark:bg-amber-950/30">
          <div className="mb-1 text-xs font-semibold text-amber-800 dark:text-amber-300">Media-reported claims (not verified by StockBrief)</div>
          {x.mediaReported.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {x.mediaReported.map((f, n) => (
                <li key={n}>{f}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">None.</p>
          )}
        </div>
      </section>

      <section aria-label="System-generated interpretation" className="rounded-xl border border-slate-200 p-3 dark:border-line-dark">
        <div className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
          System-generated interpretation (fixed templates by event type - not analysis, not advice)
        </div>
        <p>
          <span className="font-medium">Why it may matter: </span>
          {i.why}
        </p>
        {i.positives.length > 0 && (
          <div className="mt-2">
            <div className="font-medium text-green-700 dark:text-green-300">Potential positive implications</div>
            <ul className="list-disc pl-5">
              {i.positives.map((p, n) => (
                <li key={n}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        {i.negatives.length > 0 && (
          <div className="mt-2">
            <div className="font-medium text-red-700 dark:text-red-300">Potential negative implications</div>
            <ul className="list-disc pl-5">
              {i.negatives.map((p, n) => (
                <li key={n}>{p}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="mt-2">
          <div className="font-medium">What to monitor</div>
          <ul className="list-disc pl-5">
            {i.monitor.map((p, n) => (
              <li key={n}>{p}</li>
            ))}
          </ul>
        </div>
        <p className="mt-2">
          <span className="font-medium">Long-term thesis: </span>
          {i.thesisNote}
        </p>
      </section>
    </div>
  );
}

interface Props {
  event: NewsEvent;
  defaultOpen?: boolean;
}

export function EventCard({ event, defaultOpen = false }: Props) {
  const { state, isSaved, isRead, toggleSaved, setRead, now } = useApp();
  const [open, setOpen] = useState(defaultOpen);
  const saved = isSaved(event);
  const read = isRead(event);
  const linked = event.items.filter((i) => i.url);

  const RAIL = { CRITICAL: ['#b3261e', 6], HIGH: ['#9a6f10', 5], MEDIUM: ['#6f82c9', 3], LOW: ['#c9cfc7', 2] } as const;
  const [railColor, railWidth] = RAIL[event.importance];
  const symbols = event.symbols.length ? event.symbols : event.industrySymbols;
  const firstCompany = state.companies.find((c) => c.symbol === symbols[0]);

  return (
    <article className={`card relative overflow-hidden !pl-6 ${read ? 'opacity-85' : ''}`} data-testid="event-card" data-event-id={event.id}>
      {/* Severity rail: colour and thickness both encode priority. */}
      <span className="absolute inset-y-0 left-0" style={{ width: railWidth, background: railColor }} aria-hidden="true" />

      <div className="flex items-center gap-2.5">
        {firstCompany && <CompanyLogo company={firstCompany} size={28} />}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
          {symbols.map((s) => {
            const c = state.companies.find((x) => x.symbol === s);
            return (
              <button key={s} type="button" className="font-medium text-ink hover:underline dark:text-slate-100" onClick={() => c && navigate(`/company/${c.id}`)}>
                {c?.name ?? s}
              </button>
            );
          })}
          <span className="text-slate-500 dark:text-slate-400" title={formatDateTime(event.publishedAt)}>
            {timeAgo(event.publishedAt, now)}
          </span>
        </div>
        {!read && <span className="h-2 w-2 shrink-0 rounded-full bg-navy-500" title="Unread" aria-label="Unread" />}
      </div>

      <h3 className={`mt-2 font-display text-[17px] leading-snug ${read ? 'font-medium' : 'font-semibold'}`}>{event.headline}</h3>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <ImportanceBadge level={event.importance} />
        <SentimentBadge sentiment={event.sentiment} />
        <CategoryBadge category={event.category} />
        {event.demo && <DemoBadge />}
        {event.hasOfficial && <OfficialBadge />}
        {event.hedged && !event.hasOfficial && <HedgedBadge />}
        {event.relevance === 'industry' && <span className="text-xs text-slate-500">Sector news</span>}
      </div>

      <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
        {event.items.length > 1
          ? `${event.items.length} articles from ${event.sourceNames.length} source${event.sourceNames.length > 1 ? 's' : ''}`
          : event.sourceNames[0]}
      </p>
      {event.summary && <p className="muted mt-2 line-clamp-2">{event.summary}</p>}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            if (!open) setRead(event, true);
          }}
        >
          <ChevronDown size={14} className={open ? 'rotate-180' : ''} />
          {open ? 'Hide details' : 'Why it matters'}
        </button>
        <button type="button" className={`btn btn-sm ${saved ? 'btn-primary' : 'btn-ghost'}`} aria-pressed={saved} onClick={() => toggleSaved(event)}>
          <Bookmark size={14} />
          {saved ? 'Saved' : 'Save'}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRead(event, !read)}>
          <Eye size={14} />
          {read ? 'Mark unread' : 'Mark read'}
        </button>
      </div>

      {open && (
        <div className="mt-3 border-t border-slate-200 pt-3 dark:border-line-dark">
          <section aria-label="Why this priority">
            <h4 className="mb-1 text-sm font-semibold">Why this priority (keyword rules, not AI)</h4>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {event.reasons.map((r, n) => (
                <li key={n}>{r}</li>
              ))}
            </ul>
          </section>

          <ImpactPanel event={event} />

          <section aria-label="Sources" className="mt-3">
            <h4 className="mb-1 text-sm font-semibold">
              {event.items.length > 1 ? `All ${event.items.length} articles on this event` : 'Original source'}
            </h4>
            <ul className="space-y-1.5 text-sm">
              {event.items.map((i) => (
                <li key={i.id} className="flex items-start gap-2">
                  {i.url ? (
                    <a
                      href={i.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-start gap-1.5 link"
                      onClick={() => setRead(event, true)}
                    >
                      <ExternalLink size={14} className="mt-0.5 shrink-0" />
                      <span>
                        <span className="font-medium">{i.sourceName}</span>: {i.headline}
                      </span>
                    </a>
                  ) : (
                    <span className="text-slate-600 dark:text-slate-300">
                      <span className="font-medium">{i.sourceName}</span>: {i.headline} <em>(demo story - no real source link)</em>
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {linked.length === 0 && !event.demo && <p className="muted">No link available.</p>}
          </section>
        </div>
      )}
    </article>
  );
}
