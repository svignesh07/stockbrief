/**
 * "Since your last visit": the app remembers when you were last active, and a new visit starts after 30 idle
 * minutes. `since` is the moment the previous visit ended, which is what Home compares new stories against.
 * Kept in this browser only.
 */
export interface Visit {
  /** End of the previous visit (epoch ms), or null on the very first visit. */
  since: number | null;
  /** Last time this browser had the app open. */
  lastActive: number;
}

export const SESSION_GAP_MS = 30 * 60 * 1000;

export function parseVisit(raw: unknown): Visit | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const v = raw as Partial<Visit>;
  if (typeof v.lastActive !== 'number' || !Number.isFinite(v.lastActive)) return null;
  const since = typeof v.since === 'number' && Number.isFinite(v.since) ? v.since : null;
  return { since, lastActive: v.lastActive };
}

/** Visit state for an app start at `now`, given what was stored. */
export function nextVisit(stored: Visit | null, now: number): Visit {
  if (!stored) return { since: null, lastActive: now };
  if (now - stored.lastActive > SESSION_GAP_MS) return { since: stored.lastActive, lastActive: now };
  return { since: stored.since, lastActive: now };
}

export function touchVisit(v: Visit, now: number): Visit {
  return { ...v, lastActive: now };
}
