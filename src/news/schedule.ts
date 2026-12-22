/**
 * Throttle-safe scheduling for per-company news (Google News RSS searches).
 *
 * The principle: never look like a crawler. Few requests per run, one at a
 * time, randomised pauses, a hard stop at the FIRST sign of throttling, and a
 * cool-down that survives between runs (stored in the shard index, which the
 * workflow caches). Every company still gets covered, by rotation: each run
 * refreshes only the stalest few.
 */

export interface ShardEntry {
  /** File name inside the news directory, e.g. "TCS.json". */
  file: string;
  /** ISO time this company's search last completed. */
  fetchedAt: string;
  /** Stories kept in the shard. */
  count: number;
}

/** Gate and back-off state of one search provider (each provider is throttled independently). */
export interface ProviderState {
  /** When a run last made requests with this provider (gates back-to-back runs). */
  lastRunAt: string | null;
  /** No requests are made before this time (set after a throttling signal). */
  cooldownUntil: string | null;
  /** Consecutive runs that ended in a throttling signal (drives the back-off). */
  strikes: number;
}

export interface ShardIndex extends ProviderState {
  generatedAt: string | null;
  /** Google's state is the top-level lastRunAt / cooldownUntil / strikes (kept for older cached indexes); other providers are here. */
  providers?: { bing?: ProviderState };
  companies: Record<string, ShardEntry>;
}

export const EMPTY_INDEX: ShardIndex = { generatedAt: null, lastRunAt: null, cooldownUntil: null, strikes: 0, companies: {} };

export const LIMITS = {
  /**
   * Searches per run for Google News. Google throttled a run of 32 after 9 searches (HTTP 429), so it
   * stays at 20 (20 x 8 runs = 160 a day).
   */
  budget: 20,
  /**
   * Searches per run for Bing News. A run of 60 was clean, but a run of 120 (plus 20 taken over from Google) was
   * blocked after 63 searches an hour after the 60, so it stays at 50. 50 x 8 runs = 400 a day; with Google's 160
   * that refreshes all 500 companies about once a day. If Bing ever throttles, it stops at once and pauses.
   */
  bingBudget: 50,
  /**
   * Failover ceiling per run. When the other engine is paused (or stops early), an engine may take over
   * its unused budget, but never beyond this: Google throttled at 32, and Bing has only been seen at 44.
   */
  maxBudget: { google: 26, bing: 60 },
  /** A company is not searched again sooner than this. */
  minAgeMs: 6 * 3600 * 1000,
  /** Automatic runs closer together than this make no requests (a push right after a scheduled run). */
  minGapMs: 2 * 3600 * 1000,
  /** Random pause between two searches. */
  delayMinMs: 10_000,
  delayMaxMs: 20_000,
  /** Stories kept per company. */
  maxItemsPerShard: 12,
  /** Stop the run after this many failures in a row (network trouble, odd answers). */
  maxConsecutiveFailures: 4,
  /** Share of the budget that "priority" companies may use, so the long tail keeps rotating. */
  priorityShare: 0.5,
} as const;

/** "M&M" -> "M_M.json"; deterministic and safe on every file system. */
export function shardFile(symbol: string): string {
  return `${symbol.toUpperCase().replace(/[^A-Z0-9-]/g, '_')}.json`;
}

const ageOf = (iso: string | undefined, now: number): number => {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Infinity : now - t;
};

/**
 * Which companies to search in this run, most useful first:
 *  1. priority companies (the user's list, defaults, companies being followed) that are due,
 *     using at most `priorityShare` of the budget,
 *  2. companies never searched (in universe order),
 *  3. the stalest remaining ones.
 * A company younger than `minAgeMs` is never due.
 */
export function planRun(opts: {
  universe: readonly string[];
  priority?: readonly string[];
  index: Pick<ShardIndex, 'companies'>;
  now: number;
  budget?: number;
  minAgeMs?: number;
}): string[] {
  const budget = opts.budget ?? LIMITS.budget;
  const minAge = opts.minAgeMs ?? LIMITS.minAgeMs;
  const age = (s: string) => ageOf(opts.index.companies[s]?.fetchedAt, opts.now);
  const due = (s: string) => age(s) >= minAge;

  const chosen: string[] = [];
  const seen = new Set<string>();
  const take = (list: string[], cap: number) => {
    for (const s of list) {
      if (chosen.length >= cap) break;
      if (!seen.has(s)) {
        seen.add(s);
        chosen.push(s);
      }
    }
  };
  const stalestFirst = (list: string[]) => [...list].sort((a, b) => age(b) - age(a));

  // A priority symbol that is not in the universe (a typo, a company outside this run's scope) can never be searched.
  const inUniverse = new Set(opts.universe.map((s) => s.toUpperCase()));
  const priority = [...new Set((opts.priority ?? []).map((s) => s.toUpperCase()))].filter((s) => inUniverse.has(s) && due(s));
  take(stalestFirst(priority), Math.max(1, Math.floor(budget * LIMITS.priorityShare)));

  const rest = opts.universe.map((s) => s.toUpperCase()).filter((s) => !seen.has(s) && due(s));
  const never = rest.filter((s) => !opts.index.companies[s]);
  take(never, budget);
  take(stalestFirst(rest.filter((s) => opts.index.companies[s])), budget);
  return chosen;
}

/** Hours to stay quiet after the n-th throttling signal in a row: 6, 12, 24, then 48. */
export function cooldownHours(strikes: number): number {
  return Math.min(48, 6 * 2 ** Math.max(0, strikes - 1));
}

/**
 * Failover: how many searches beyond its own budget an engine may take from the unused `pool` (searches the
 * other engine cannot use this run), never going past `max` in total.
 */
export function failoverExtra(own: number, pool: number, max: number): number {
  return Math.max(0, Math.min(Math.floor(pool), max - own));
}

/** May this run make any request at all? `manual` = someone pressed "Run workflow". */
export function runGate(index: Pick<ProviderState, 'cooldownUntil' | 'lastRunAt'>, now: number, manual = false): { run: boolean; reason?: string } {
  const until = index.cooldownUntil ? Date.parse(index.cooldownUntil) : NaN;
  if (!Number.isNaN(until) && until > now) return { run: false, reason: `cooling down after a throttling signal until ${index.cooldownUntil}` };
  const last = index.lastRunAt ? Date.parse(index.lastRunAt) : NaN;
  if (!manual && !Number.isNaN(last) && now - last < LIMITS.minGapMs) return { run: false, reason: `the previous run was less than ${LIMITS.minGapMs / 3600000} h ago` };
  return { run: true };
}

/**
 * Does this answer mean "slow down"? Besides the obvious statuses, Google sometimes
 * answers 200 with a consent / "unusual traffic" HTML page instead of a feed.
 */
export function isThrottleSignal(status: number, body: string | null): boolean {
  if (status === 429 || status === 403 || status === 503) return true;
  if (status >= 200 && status < 300) {
    const head = (body ?? '').slice(0, 2000).toLowerCase();
    if (!/<(rss|feed|channel)\b/.test(head)) return true; // not a feed: a block page
  }
  return false;
}

/** Random pause in [min, max] ms. `rand` is injectable for tests. */
export function jitter(min = LIMITS.delayMinMs, max = LIMITS.delayMaxMs, rand: () => number = Math.random): number {
  return Math.round(min + rand() * (max - min));
}
