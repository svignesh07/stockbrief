import { useMemo } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import { NIFTY500 } from '../data/nifty500';
import { inWindow } from '../news/filters';
import { recentActions } from '../services/actions';
import { changeFor, topMovers } from '../services/movers';
import type { Mover } from '../services/movers';
import { formatSignedPct } from '../services/networth';
import { calcPosition } from '../services/portfolio';
import { buildPulse, UNEXPLAINED_PCT } from '../services/pulse';
import type { PulseRow } from '../services/pulse';
import { formatInr, timeAgo } from '../utils/format';
import { ExternalLink, TrendingDown, TrendingUp } from './icons';

const NAMES = new Map(NIFTY500.map(([sym, name]) => [sym.toUpperCase(), name.replace(/\s+(ltd|limited)\.?$/i, '')]));

/** What arrived since the previous visit, as counts per company. No story text: that lives on News and company pages. */
export function SinceLastVisit() {
  const { state, events, now, sinceVisit, actions } = useApp();
  const mine = useMemo(() => new Map(state.companies.map((c) => [c.symbol.toUpperCase(), c])), [state.companies]);

  const summary = useMemo(() => {
    if (sinceVisit === null) return null;
    const fresh = events.filter(
      (e) => e.relevance === 'direct' && Date.parse(e.publishedAt) > sinceVisit && inWindow(e.publishedAt, '48h', now) && e.symbols.some((s) => mine.has(s.toUpperCase()))
    );
    const perCompany = new Map<string, number>();
    for (const e of fresh) for (const s of e.symbols) if (mine.has(s.toUpperCase())) perCompany.set(s.toUpperCase(), (perCompany.get(s.toUpperCase()) ?? 0) + 1);
    const flagged = [...mine.keys()].filter((s) => recentActions(actions, s, now).some((a) => Date.parse(a.date) + 24 * 3600e3 > sinceVisit));
    return {
      total: fresh.length,
      high: fresh.filter((e) => e.importance === 'CRITICAL' || e.importance === 'HIGH').length,
      companies: [...perCompany.entries()].sort((a, b) => b[1] - a[1]),
      flagged,
    };
  }, [events, mine, now, sinceVisit, actions]);

  if (!summary || state.companies.length === 0) return null;
  const when = timeAgo(new Date(sinceVisit as number).toISOString(), now);
  return (
    <section aria-label="Since your last visit" data-testid="since-visit">
      <h2 className="section-title">Since your last visit</h2>
      <div className="card">
        {summary.total === 0 && summary.flagged.length === 0 ? (
          <p className="muted">Nothing new about your companies since {when}.</p>
        ) : (
          <>
            <p className="text-sm">
              {summary.total > 0 ? (
                <>
                  <strong className="tabular-nums">{summary.total}</strong> new {summary.total === 1 ? 'story' : 'stories'} about{' '}
                  <strong className="tabular-nums">{summary.companies.length}</strong> of your companies since {when}
                  {summary.high > 0 && (
                    <>
                      , <strong className="tabular-nums">{summary.high}</strong> high priority
                    </>
                  )}
                  .
                </>
              ) : (
                <>No new stories about your companies since {when}.</>
              )}
              {summary.flagged.length > 0 && <> {summary.flagged.length === 1 ? 'A company has' : `${summary.flagged.length} companies have`} a new split or bonus.</>}
            </p>
            {summary.companies.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {summary.companies.slice(0, 6).map(([sym, n]) => {
                  const c = mine.get(sym)!;
                  return (
                    <button key={sym} type="button" onClick={() => navigate(`/company/${c.id}`)} className="chip bg-black/5 text-slate-700 hover:bg-black/10 dark:bg-white/10 dark:text-slate-200" data-testid={`since-${c.id}`}>
                      {c.symbol} <strong className="tabular-nums">{n}</strong>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

function MoverRow({ m }: { m: Mover }) {
  const { state } = useApp();
  const mine = state.companies.find((c) => c.symbol.toUpperCase() === m.symbol);
  const up = m.changePct >= 0;
  const body = (
    <>
      {/* The name may be long ("Crompton Greaves Consumer Electricals"): it truncates on its own line and the
          figures never shrink, so a row can never be wider than its card, whatever the screen. */}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium" title={NAMES.get(m.symbol) ?? m.symbol}>
          {NAMES.get(m.symbol) ?? m.symbol}
        </span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">{m.symbol}</span>
      </span>
      <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{formatInr(m.price)}</span>
      <span className={`w-16 shrink-0 text-right font-semibold tabular-nums ${up ? 'text-gain dark:text-green-400' : 'text-loss dark:text-red-300'}`}>{formatSignedPct(m.changePct / 100)}</span>
    </>
  );
  return (
    <li>
      {mine ? (
        <button type="button" onClick={() => navigate(`/company/${mine.id}`)} className="flex w-full min-w-0 items-center gap-2 py-1.5 text-left text-sm hover:underline" data-testid={`mover-${m.symbol}`}>
          {body}
        </button>
      ) : (
        <div className="flex min-w-0 items-center gap-2 py-1.5 text-sm" data-testid={`mover-${m.symbol}`}>
          {body}
        </div>
      )}
    </li>
  );
}

/** Day movers from the delayed price snapshot: first among the companies you follow, then across the NIFTY 500. */
export function MarketMovers() {
  const { state, prices, actions, now } = useApp();
  // Holdings are covered by the Portfolio pulse (ranked by rupees), so here "your companies" means the ones you only watch.
  const hasPulse = state.companies.some((c) => c.status === 'OWNED' && calcPosition(c.transactions).quantity > 0);
  const mineSymbols = useMemo(() => state.companies.filter((c) => !hasPulse || c.status !== 'OWNED').map((c) => c.symbol), [state.companies, hasPulse]);
  const mine = useMemo(() => topMovers(prices, actions, mineSymbols, now, 3), [prices, actions, mineSymbols, now]);
  const market = useMemo(() => topMovers(prices, actions, NIFTY500.map(([s]) => s), now, 5), [prices, actions, now]);
  if (!prices || (!market.gainers.length && !market.losers.length)) return null;
  const asOf = prices.marketTime ?? prices.generatedAt;
  const hasMine = mine.gainers.length + mine.losers.length > 0;
  const hasFollowed = mineSymbols.some((s) => changeFor(prices, s));

  const Col = ({ title, icon, list, testid }: { title: string; icon: 'up' | 'down'; list: Mover[]; testid: string }) => (
    // min-w-0: a grid item otherwise refuses to be narrower than its widest content and stretches the whole page.
    <div className="card min-w-0" data-testid={testid}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon === 'up' ? <TrendingUp size={15} className="text-gain dark:text-green-400" aria-hidden="true" /> : <TrendingDown size={15} className="text-loss dark:text-red-300" aria-hidden="true" />}
        {title}
      </h3>
      {list.length ? <ul className="mt-1 divide-y divide-slate-200 dark:divide-line-dark">{list.map((m) => <MoverRow key={m.symbol} m={m} />)}</ul> : <p className="muted mt-1">None today.</p>}
    </div>
  );

  return (
    <section aria-label="Market movers" data-testid="movers">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="section-title !mb-0">Movers</h2>
        <span className="muted text-xs">Delayed prices, change since the previous close &middot; {timeAgo(asOf, now)}</span>
      </div>
      {hasFollowed && hasMine && (
        <>
          <p className="muted mb-2 text-xs font-medium uppercase tracking-wide">{hasPulse ? 'Among companies you watch' : 'Among your companies'}</p>
          <div className="mb-4 grid gap-3 sm:grid-cols-2">
            <Col title="Up" icon="up" list={mine.gainers} testid="movers-mine-up" />
            <Col title="Down" icon="down" list={mine.losers} testid="movers-mine-down" />
          </div>
        </>
      )}
      <p className="muted mb-2 text-xs font-medium uppercase tracking-wide">NIFTY 500</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Col title="Top gainers" icon="up" list={market.gainers} testid="movers-market-up" />
        <Col title="Top losers" icon="down" list={market.losers} testid="movers-market-down" />
      </div>
      <p className="muted mt-2 text-xs">Companies with a recent split or bonus are left out, because their price change can be mechanical. Not advice.</p>
    </section>
  );
}

const signedInr = (n: number) => `${n > 0 ? '+' : n < 0 ? '\u2212' : ''}${formatInr(Math.abs(n))}`;
const tone = (n: number) => (n > 0 ? 'text-gain dark:text-green-400' : n < 0 ? 'text-loss dark:text-red-300' : 'text-slate-600 dark:text-slate-300');

function PulseItem({ r }: { r: PulseRow }) {
  return (
    <li className="min-w-0 py-2" data-testid={`pulse-${r.symbol}`}>
      <div className="flex min-w-0 items-start gap-2">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => navigate(`/company/${r.id}`)}>
          <span className="block truncate text-sm font-medium" title={r.name}>{r.name}</span>
          <span className="muted block truncate text-xs">
            {r.symbol} &middot; {r.quantity} {r.quantity === 1 ? 'share' : 'shares'}
          </span>
        </button>
        <div className="shrink-0 text-right">
          <div className={`text-sm font-semibold tabular-nums ${tone(r.impact)}`}>{signedInr(r.impact)}</div>
          <div className="muted text-xs tabular-nums">
            {formatSignedPct(r.changePct / 100)}
            {r.shareOfTotal !== null && <> &middot; {Math.round(r.shareOfTotal * 100)}% of the day&apos;s {r.impact > 0 ? 'gains' : 'losses'}</>}
          </div>
        </div>
      </div>
      {r.headlines.length > 0 && (
        <ul className="mt-1 space-y-0.5" aria-label={`Headlines for ${r.name}`}>
          {r.headlines.map((h) => (
            <li key={h.url} className="min-w-0">
              <a href={h.url} target="_blank" rel="noopener noreferrer" title={h.headline} className="flex min-w-0 items-start gap-1 text-xs text-slate-700 hover:underline dark:text-slate-300">
                <ExternalLink size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 truncate">
                  {h.headline} <span className="muted">&middot; {h.sourceName}</span>
                </span>
              </a>
            </li>
          ))}
          {r.headlineCount > r.headlines.length && <li className="muted pl-4 text-xs">+{r.headlineCount - r.headlines.length} more on the company page</li>}
        </ul>
      )}
      {r.unexplained ? (
        <p className="mt-1 text-xs" data-testid={`pulse-nonews-${r.symbol}`}>
          <span className="chip bg-amber-100 text-brass dark:bg-amber-950/60 dark:text-amber-200">Moved {Math.abs(r.changePct).toFixed(1)}%, no news found in our sources</span>
        </p>
      ) : (
        r.headlineCount === 0 && <p className="muted mt-1 text-xs">No headlines in the last 48 hours.</p>
      )}
    </li>
  );
}

/**
 * "What moved my investments today": your holdings ranked by their rupee effect on the day, with the related
 * headlines and any split or bonus notice. Delayed prices, calculated in the browser, no recommendations.
 */
export function PortfolioPulse() {
  const { state, prices, actions, events, now } = useApp();
  const pulse = useMemo(() => buildPulse(state.companies, prices, actions, events, now), [state.companies, prices, actions, events, now]);
  if (pulse.holdings === 0) return null;
  const word = pulse.total !== null && pulse.total < 0 ? 'fell' : 'rose';

  const Col = ({ title, icon, list, testid }: { title: string; icon: 'up' | 'down'; list: PulseRow[]; testid: string }) => (
    <div className="card min-w-0" data-testid={testid}>
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        {icon === 'up' ? <TrendingUp size={15} className="text-gain dark:text-green-400" aria-hidden="true" /> : <TrendingDown size={15} className="text-loss dark:text-red-300" aria-hidden="true" />}
        {title}
      </h3>
      {list.length ? <ul className="mt-1 divide-y divide-slate-200 dark:divide-line-dark">{list.map((r) => <PulseItem key={r.symbol} r={r} />)}</ul> : <p className="muted mt-1 text-sm">None today.</p>}
    </div>
  );

  return (
    <section aria-label="Daily portfolio pulse" data-testid="pulse">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="section-title !mb-0">Portfolio pulse</h2>
        <span className="muted text-xs" data-testid="pulse-asof">
          {pulse.asOf ? <>Delayed prices, change since the previous close &middot; {timeAgo(pulse.asOf, now)}</> : 'No prices yet'}
        </span>
      </div>
      {!prices ? (
        <div className="card text-sm" data-testid="pulse-noprices">
          Delayed prices have not loaded yet, so today&apos;s move cannot be worked out. They are rebuilt by the scheduled workflow; try Refresh in a moment.
        </div>
      ) : (
        <>
          {pulse.total !== null ? (
            <p className="mb-3 text-sm" data-testid="pulse-total">
              Your holdings {word} <strong className={tone(pulse.total)}>{formatInr(Math.abs(pulse.total))}</strong>
              {pulse.totalPct !== null && <> ({formatSignedPct(pulse.totalPct)})</>} in the last trading day
              {pulse.rows.length < pulse.holdings && <span className="muted"> &middot; counting {pulse.rows.length} of {pulse.holdings} holdings</span>}.
            </p>
          ) : (
            <p className="muted mb-3 text-sm" data-testid="pulse-total">None of your holdings could be counted for today&apos;s move; see the notes below.</p>
          )}
          {pulse.rows.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Col title="Pushed your value up" icon="up" list={pulse.up} testid="pulse-up" />
              <Col title="Pulled your value down" icon="down" list={pulse.down} testid="pulse-down" />
            </div>
          )}
          {pulse.skipped.length > 0 && (
            <div className="card mt-3 min-w-0" data-testid="pulse-skipped">
              <h3 className="text-sm font-semibold">Not counted</h3>
              <ul className="mt-1 space-y-1">
                {pulse.skipped.map((s) => (
                  <li key={s.symbol} className="min-w-0 text-xs">
                    <button type="button" className="font-medium hover:underline" onClick={() => navigate(`/company/${s.id}`)}>
                      {s.name}
                    </button>
                    <span className="muted"> &middot; {s.detail}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <p className="muted mt-2 text-xs">
        Rupee effect is your shares &times; today&apos;s price change; purchases made on the trading day are not counted. Headlines come from your chosen publishers only, so "no news found" means none in our sources, not that there was none (a move of {UNEXPLAINED_PCT}% or more gets the tag). Not advice.
      </p>
    </section>
  );
}
