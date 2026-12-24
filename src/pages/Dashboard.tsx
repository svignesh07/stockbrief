import { useMemo } from "react";
import type { Company, NewsEvent } from "../types";
import { useApp } from "../hooks/useApp";
import { navigate } from "../hooks/useRoute";
import { StatusBanner } from "../components/StatusBanner";
import { EmptyState, PriceLine } from "../components/Common";
import { CompanyLogo } from "../components/CompanyLogo";
import { MarketMovers, PortfolioPulse, SinceLastVisit } from "../components/HomeSections";
import {
  ChevronRight,
  Flag,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from "../components/icons";
import {
  formatDateTime,
  formatInr,
  formatLongDate,
  greeting,
  shortDate,
  timeAgo,
} from "../utils/format";
import { describeAction, recentActions } from "../services/actions";
import type { ActionsFile, CorporateAction } from "../services/actions";
import { inWindow } from "../news/filters";
import { calcPosition, portfolioTotals } from "../services/portfolio";
import {
  formatInrWhole,
  formatSignedInr,
  formatSignedPct,
} from "../services/networth";
import { valuePortfolio } from "../services/prices";
import { AUTO_REFRESH_MINUTES, HEADLINES_REFRESH_MINUTES, SNAPSHOT_REFRESH_HOURS } from "../news/sources";

/** Home always looks at the last 48 hours; there is no window to choose. */
const WINDOW = "48h" as const;

interface Attention {
  company: Company;
  critical: number;
  high: number;
  negative: number;
  categories: string[];
  latest: string;
  /** A split or bonus in the last 90 days (the price fell, the share count rose: not a loss). */
  action?: CorporateAction;
}

/**
 * One entry per company that has high-priority news about it, or a split / bonus in the last 90 days.
 * Counts and topics only: no story text.
 */
function attentionFor(
  companies: Company[],
  events: NewsEvent[],
  actions: ActionsFile | null,
  now: number,
): Attention[] {
  const out: Attention[] = [];
  for (const company of companies) {
    const action = recentActions(actions, company.symbol, now)[0];
    const hot = events.filter(
      (e) =>
        e.relevance === "direct" &&
        e.symbols.includes(company.symbol) &&
        (e.importance === "CRITICAL" || e.importance === "HIGH"),
    );
    if (!hot.length && !action) continue;
    const cats = new Map<string, number>();
    for (const e of hot)
      if (e.category !== "General")
        cats.set(e.category, (cats.get(e.category) ?? 0) + 1);
    out.push({
      company,
      critical: hot.filter((e) => e.importance === "CRITICAL").length,
      high: hot.filter((e) => e.importance === "HIGH").length,
      negative: hot.filter((e) => e.sentiment === "NEGATIVE").length,
      categories: [...cats.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([c]) => c)
        .slice(0, 3),
      latest: hot.length
        ? hot.reduce(
            (m, e) =>
              Date.parse(e.publishedAt) > Date.parse(m) ? e.publishedAt : m,
            hot[0]!.publishedAt,
          )
        : "",
      ...(action ? { action } : {}),
    });
  }
  return out.sort(
    (a, b) =>
      b.critical - a.critical ||
      b.high - a.high ||
      Date.parse(b.latest) - Date.parse(a.latest),
  );
}

export function Dashboard() {
  const {
    state,
    dispatch,
    events,
    now,
    cache,
    loading,
    refresh,
    freshness,
    prices,
    actions,
  } = useApp();
  const today = new Date(now);

  const inWin = useMemo(
    () => events.filter((e) => inWindow(e.publishedAt, WINDOW, now)),
    [events, now],
  );
  const attention = useMemo(
    () => attentionFor(state.companies, inWin, actions, now),
    [state.companies, inWin, actions, now],
  );
  const attentionSymbols = useMemo(
    () => new Set(attention.map((a) => a.company.symbol)),
    [attention],
  );
  const countFor = (symbol: string) =>
    inWin.filter((e) => e.symbols.includes(symbol)).length;

  // A company you have sold completely is still followed, so it sits with the ones you watch.
  const holds = (c: (typeof state.companies)[number]) => c.status === "OWNED" && calcPosition(c.transactions).quantity > 0;
  const owned = state.companies.filter(holds);
  const watching = state.companies.filter((c) => !holds(c));
  const totals = portfolioTotals(state.companies);
  const valuation = useMemo(
    () => valuePortfolio(state.companies, prices),
    [state.companies, prices],
  );
  const hasHoldings = totals.holdings > 0;
  const hasPrices = hasHoldings && valuation.priced > 0;
  const hasAnyNews = events.length > 0;

  const following = state.companies.length;

  const gainTone = (n: number) =>
    n >= 0 ? "text-[#8be0b0]" : "text-[#ffb4ab]";

  return (
    <div className="space-y-6">
      <StatusBanner />

      {/* Overview: greeting, net worth, and how fresh the data is. */}
      <section
        aria-label="Overview"
        className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-navy-700 via-navy-900 to-navy-950 p-5 text-white shadow-sm ring-1 ring-white/10 sm:p-7"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-white/[0.06]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 right-24 h-56 w-56 rounded-full bg-navy-400/10"
        />

        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm text-navy-100">
              {greeting(today)} {formatLongDate(today)}
            </p>
            {/* Current is the headline; Invested sits beside it, clearly smaller. Both start at 0. */}
            <div className="mt-3 flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-navy-200">
                  Current
                </p>
                <p
                  className="mt-0.5 font-sans text-4xl font-bold leading-none tracking-tight sm:text-5xl"
                  style={{ fontFeatureSettings: '"tnum" 0' }}
                  data-testid="home-net-worth"
                >
                  {formatInrWhole(valuation.currentValue)}
                </p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-navy-200">
                  Invested
                </p>
                <p
                  className="mt-0.5 font-sans text-xl font-semibold leading-none text-navy-100 sm:text-2xl"
                  style={{ fontFeatureSettings: '"tnum" 0' }}
                  data-testid="home-invested"
                >
                  {formatInrWhole(valuation.invested)}
                </p>
              </div>
            </div>
            {hasPrices ? (
              <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span
                  className={`inline-flex items-center gap-1 font-semibold ${gainTone(valuation.gain)}`}
                >
                  {valuation.gain >= 0 ? (
                    <TrendingUp size={15} />
                  ) : (
                    <TrendingDown size={15} />
                  )}
                  {formatSignedInr(valuation.gain)}
                  {valuation.gainPct !== null && (
                    <> ({formatSignedPct(valuation.gainPct)})</>
                  )}
                </span>
                {valuation.dayChange !== null && (
                  <span className="text-navy-100">
                    Today{" "}
                    <span
                      className={`font-medium ${gainTone(valuation.dayChange)}`}
                    >
                      {formatSignedInr(valuation.dayChange)}
                    </span>
                  </span>
                )}
              </p>
            ) : (
              <p className="mt-3 text-sm text-navy-200">
                {hasHoldings
                  ? `Across ${totals.holdings} holding${totals.holdings === 1 ? "" : "s"}. Current prices are not available, so Current is counted at cost.`
                  : "Add a purchase to see how your holdings are doing."}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
            <button
              type="button"
              className="btn border-white/25 bg-white/10 text-white hover:bg-white/20"
              onClick={() => void refresh(true)}
              disabled={loading}
              data-testid="refresh"
            >
              <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
              {loading ? "Refreshing" : "Refresh news"}
            </button>
            {hasHoldings ? (
              <button
                type="button"
                className="text-sm text-navy-100 underline underline-offset-2 hover:text-white"
                onClick={() => navigate("/portfolio")}
              >
                Open portfolio
              </button>
            ) : (
              <button
                type="button"
                className="btn border-white bg-white text-navy-900 hover:bg-navy-50"
                onClick={() => navigate("/portfolio")}
              >
                Add a purchase
              </button>
            )}
          </div>
        </div>

        {/* Status strip: what is tracked, what needs a look, how fresh it is. */}
        <dl className="relative mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-xl bg-white/10 text-center text-sm">
          <div className="bg-navy-950/40 px-2 py-3">
            <dd className="text-xl font-semibold tabular-nums">
              {state.companies.length}
            </dd>
            <dt className="text-xs text-navy-200">following</dt>
          </div>
          <div className="bg-navy-950/40 px-2 py-3">
            <dd
              className={`text-xl font-semibold tabular-nums ${attention.length ? "text-[#ffd479]" : ""}`}
              data-testid="attention-count"
            >
              {attention.length}
            </dd>
            <dt className="text-xs text-navy-200">need attention</dt>
          </div>
          <div className="bg-navy-950/40 px-2 py-3" data-testid="last-refresh">
            <dd className="text-xl font-semibold">
              {cache.lastSuccessAt
                ? timeAgo(cache.lastSuccessAt, now)
                : "never"}
            </dd>
            <dt className="text-xs text-navy-200">last refreshed</dt>
          </div>
        </dl>
        <p
          className="relative mt-3 text-xs text-navy-200"
          data-testid="refresh-cadence"
        >
          Headlines are refreshed about every {HEADLINES_REFRESH_MINUTES}{" "}
          minutes and company searches every {SNAPSHOT_REFRESH_HOURS} hours.
          This page checks for new ones every {AUTO_REFRESH_MINUTES} minutes
          while it is open.
          {cache.dataAsOf && (
            <> Data generated {formatDateTime(cache.dataAsOf)}.</>
          )}
        </p>
      </section>

      {following > 0 && !hasAnyNews && (
        <EmptyState
          title={
            freshness === "none"
              ? "Fetch your first news"
              : "No relevant news found"
          }
          actions={
            <>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void refresh(true)}
                disabled={loading}
              >
                <RefreshCw
                  size={16}
                  className={loading ? "animate-spin" : ""}
                />{" "}
                Fetch news now
              </button>
              {!state.prefs.demoMode && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() =>
                    dispatch({ type: "prefs/set", patch: { demoMode: true } })
                  }
                >
                  Preview with labelled demo stories
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => navigate("/settings")}
              >
                See source status
              </button>
            </>
          }
        >
          {import.meta.env.DEV
            ? "The dev server collects news from your computer (this can take about 20 seconds the first time). If it stays empty, open the source status to see which feeds failed and why."
            : "Run npm run fetch-news (or let the scheduled workflow run) to create the news file, then refresh. StockBrief never invents news; demo stories are fictional and always labelled."}
        </EmptyState>
      )}

      {following > 0 && <SinceLastVisit />}

      {/* Needs attention: which companies, how serious, about what. The stories themselves are on the News and company pages. */}
      {following > 0 && hasAnyNews && (
        <section aria-label="Needs attention">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">
              Needs attention
            </h2>
            <button
              type="button"
              className="link text-sm"
              onClick={() => navigate("/news")}
            >
              Read the news
            </button>
          </div>

          {attention.length ? (
            <>
              <p className="muted mb-3" data-testid="briefing-headline">
                {attention.length} of {state.companies.length}{" "}
                {state.companies.length === 1
                  ? "company has"
                  : "companies have"}{" "}
                high-priority news from the last 48 hours or a recent split or
                bonus.
              </p>
              <ul
                className="grid gap-3 sm:grid-cols-2"
                data-testid="attention-list"
              >
                {attention.map((a) => {
                  const severe = a.critical > 0;
                  return (
                    <li key={a.company.id}>
                      <button
                        type="button"
                        onClick={() => navigate(`/company/${a.company.id}`)}
                        className={`group card flex h-full w-full items-start gap-3 border-l-4 text-left transition-colors hover:border-navy-300 ${severe ? "border-l-loss" : "border-l-brass"}`}
                        data-testid={`attention-${a.company.id}`}
                      >
                        <CompanyLogo company={a.company} size={40} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-display text-base font-semibold">
                              {a.company.name}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {a.company.symbol}
                            </span>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {a.critical > 0 && (
                              <span className="chip bg-red-100 text-loss dark:bg-red-950/60 dark:text-red-200">
                                {a.critical} critical
                              </span>
                            )}
                            {a.high > 0 && (
                              <span className="chip bg-amber-100 text-brass dark:bg-amber-950/60 dark:text-amber-200">
                                {a.high} high priority
                              </span>
                            )}
                            {a.action && (
                              <span
                                className="chip bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200"
                                data-testid={`action-chip-${a.company.id}`}
                              >
                                <Flag size={11} aria-hidden="true" />
                                {describeAction(a.action)} &middot;{" "}
                                {shortDate(a.action.date)}
                              </span>
                            )}
                            {a.categories.map((c) => (
                              <span
                                key={c}
                                className="chip bg-black/5 text-slate-700 dark:bg-white/10 dark:text-slate-200"
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                          {a.latest ? (
                            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                              Latest {timeAgo(a.latest, now)}
                              {a.negative > 0 && (
                                <> &middot; {a.negative} negative</>
                              )}
                            </p>
                          ) : (
                            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                              The price per share changed by this factor, so a
                              drop around that date is not a loss.
                            </p>
                          )}
                        </div>
                        <ChevronRight
                          size={18}
                          className="mt-1 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <div
              className="card flex items-start gap-3 border-green-200 bg-green-50/70 dark:border-green-900 dark:bg-green-950/30"
              data-testid="all-clear"
            >
              <ShieldCheck
                size={22}
                className="mt-0.5 shrink-0 text-gain dark:text-green-400"
              />
              <div>
                <p className="font-semibold">All clear</p>
                <p className="muted" data-testid="briefing-headline">
                  Nothing high priority about your{" "}
                  {state.companies.length === 1
                    ? "company"
                    : `${state.companies.length} companies`}{" "}
                  in the last 48 hours.
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* First visit: three clear steps instead of an empty page. */}
      {following === 0 && (
        <section aria-label="Get started" data-testid="get-started">
          <h2 className="mb-3 font-display text-xl font-semibold">
            Get started
          </h2>
          <ol className="grid gap-3 sm:grid-cols-3">
            {[
              {
                n: 1,
                title: "Follow companies",
                text: "Pick from the NIFTY 500. They go on your watchlist.",
                action: "Find companies to follow",
                go: "/discover",
                id: "find-companies",
                primary: true,
              },
              {
                n: 2,
                title: "Add what you bought",
                text: "Enter shares and price to see your current value against what you invested.",
                action: "Add a purchase",
                go: "/portfolio",
                id: "add-purchase",
                primary: false,
              },
              {
                n: 3,
                title: "See what needs attention",
                text: "Home flags the companies with high-priority news from the last 48 hours.",
                action: "",
                go: "",
                id: "step-3",
                primary: false,
              },
            ].map((step) => (
              <li key={step.n} className="card flex flex-col gap-2">
                <span
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-navy-700 text-sm font-semibold text-white dark:bg-navy-500"
                  aria-hidden="true"
                >
                  {step.n}
                </span>
                <h3 className="font-display text-base font-semibold">
                  {step.title}
                </h3>
                <p className="muted flex-1">{step.text}</p>
                {step.action && (
                  <button
                    type="button"
                    className={`btn ${step.primary ? "btn-primary" : "btn-ghost"} self-start`}
                    onClick={() => navigate(step.go)}
                    data-testid={step.id}
                  >
                    {step.action}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <PortfolioPulse />

      <MarketMovers />

      {/* Everything you follow, at a glance. */}
      {following > 0 && (
        <section aria-label="Your companies">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">
              Your companies
            </h2>
            <button
              type="button"
              className="link text-sm"
              onClick={() => navigate("/discover")}
            >
              Manage
            </button>
          </div>
          {[
            { label: "Holdings", list: owned },
            { label: "Watching", list: watching },
          ]
            .filter((g) => g.list.length > 0)
            .map((g) => (
              <div key={g.label} className="mb-4">
                <h3 className="mb-2 font-sans text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  {g.label}{" "}
                  <span className="font-normal normal-case tracking-normal">
                    ({g.list.length})
                  </span>
                </h3>
                <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                  {g.list.map((c) => {
                    const hv = valuation.holdings.get(c.symbol.toUpperCase());
                    const n = countFor(c.symbol);
                    return (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => navigate(`/company/${c.id}`)}
                          className="card relative flex h-full w-full flex-col items-start gap-2 p-3 text-left transition-colors hover:border-navy-300"
                          aria-label={`${c.name}${attentionSymbols.has(c.symbol) ? ", needs attention" : ""}`}
                          data-testid={`tile-${c.id}`}
                        >
                          <div className="flex w-full items-center gap-2.5">
                            <CompanyLogo company={c} size={34} />
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold leading-tight">
                                {c.name}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {c.symbol}
                              </p>
                            </div>
                          </div>
                          {hv && hv.price !== null ? (
                            <p className="text-sm tabular-nums">
                              <span className="font-semibold">
                                {formatInr(hv.value)}
                              </span>{" "}
                              <span
                                className={`text-xs font-medium ${hv.gain >= 0 ? "text-gain dark:text-green-400" : "text-loss dark:text-red-300"}`}
                              >
                                {hv.gain >= 0 ? "\u25B2" : "\u25BC"}{" "}
                                {formatSignedPct(hv.gainPct ?? 0)}
                              </span>
                            </p>
                          ) : (
                            <>
                              <PriceLine symbol={c.symbol} />
                              <p className="text-xs text-slate-500 dark:text-slate-400">
                                {n === 0
                                  ? "No news in 48 h"
                                  : `${n} ${n === 1 ? "story" : "stories"} in 48 h`}
                              </p>
                            </>
                          )}
                          {attentionSymbols.has(c.symbol) && (
                            <span
                              className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-loss"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
        </section>
      )}
    </div>
  );
}
