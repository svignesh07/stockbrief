/**
 * NSE trading hours and the "is a re-fetch worthwhile?" rule. Used by the
 * scheduled scripts so Yahoo is called sparsely: not more often than every
 * few hours, and not at all once a post-close price is already stored.
 *
 * Holidays are not modelled. On a holiday the (unchanged) prices are fetched
 * once after the nominal close, which is harmless and rare.
 */
const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const OPEN_MIN = 9 * 60 + 15; // 09:15 IST
const CLOSE_MIN = 15 * 60 + 30; // 15:30 IST
/** Quotes shortly after the close can still be the last intraday tick. */
const SETTLE_MS = 20 * 60 * 1000;

export const MIN_REFETCH_MS = 3 * 3600 * 1000;

/** Wall-clock parts in IST for an epoch (no DST in India). */
function ist(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), dow: d.getUTCDay(), minutes: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

const isWeekday = (dow: number) => dow >= 1 && dow <= 5;

export function isMarketOpen(now: number): boolean {
  const t = ist(now);
  return isWeekday(t.dow) && t.minutes >= OPEN_MIN && t.minutes < CLOSE_MIN;
}

/** Epoch ms of the most recent 15:30 IST close on a weekday at or before `now`. */
export function lastMarketClose(now: number): number {
  for (let back = 0; back < 8; back++) {
    const probe = now - back * 86400000;
    const t = ist(probe);
    if (!isWeekday(t.dow)) continue;
    const close = Date.UTC(t.y, t.m, t.day, 0, CLOSE_MIN, 0) - IST_OFFSET_MS;
    if (close <= now) return close;
  }
  return now;
}

/**
 * Should the script call Yahoo now?
 * - no previous file: yes
 * - previous file younger than `minAgeMs`: no
 * - market closed and the stored data is already from after the last close: no
 * - otherwise: yes
 */
export function shouldRefetch(previousGeneratedAt: string | null | undefined, now: number, minAgeMs = MIN_REFETCH_MS): boolean {
  const prev = previousGeneratedAt ? Date.parse(previousGeneratedAt) : NaN;
  if (Number.isNaN(prev)) return true;
  if (now - prev < minAgeMs) return false;
  if (!isMarketOpen(now) && prev >= lastMarketClose(now) + SETTLE_MS) return false;
  return true;
}
