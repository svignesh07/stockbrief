import test from 'node:test';
import assert from 'node:assert/strict';
import { isMarketOpen, lastMarketClose, shouldRefetch } from '../src/services/marketHours';

// IST = UTC+5:30. 2026-12-21 is a Monday.
const ist = (iso: string) => Date.parse(`${iso}+05:30`);

test('market is open 09:15-15:30 IST on weekdays only', () => {
  assert.equal(isMarketOpen(ist('2026-12-21T09:14:00')), false);
  assert.equal(isMarketOpen(ist('2026-12-21T09:15:00')), true);
  assert.equal(isMarketOpen(ist('2026-12-21T15:29:00')), true);
  assert.equal(isMarketOpen(ist('2026-12-21T15:30:00')), false);
  assert.equal(isMarketOpen(ist('2026-12-26T11:00:00')), false); // Saturday
  assert.equal(isMarketOpen(ist('2026-12-27T11:00:00')), false); // Sunday
});

test('last close skips weekends', () => {
  assert.equal(lastMarketClose(ist('2026-12-21T11:00:00')), ist('2026-12-18T15:30:00')); // Mon morning -> Fri close
  assert.equal(lastMarketClose(ist('2026-12-21T16:00:00')), ist('2026-12-21T15:30:00'));
  assert.equal(lastMarketClose(ist('2026-12-27T20:00:00')), ist('2026-12-25T15:30:00')); // Sunday -> Fri
});

test('no previous file means fetch', () => {
  assert.equal(shouldRefetch(null, ist('2026-12-21T11:00:00')), true);
  assert.equal(shouldRefetch('not a date', ist('2026-12-21T11:00:00')), true);
});

test('a file younger than 3 hours is never refetched', () => {
  const now = ist('2026-12-21T12:00:00');
  assert.equal(shouldRefetch(new Date(now - 2 * 3600e3).toISOString(), now), false);
  assert.equal(shouldRefetch(new Date(now - 4 * 3600e3).toISOString(), now), true); // market open, older than 3h
});

test('after the close, a post-close file is kept until the next session', () => {
  const evening = ist('2026-12-21T21:00:00');
  assert.equal(shouldRefetch(new Date(ist('2026-12-21T16:00:00')).toISOString(), evening), false);
  // a file from mid-session is stale once the market has closed: fetch the final prices
  assert.equal(shouldRefetch(new Date(ist('2026-12-21T12:00:00')).toISOString(), evening), true);
  // weekend: Friday post-close file is final
  assert.equal(shouldRefetch(new Date(ist('2026-12-25T16:30:00')).toISOString(), ist('2026-12-27T10:00:00')), false);
  // a post-close file from before the settle window does not count
  assert.equal(shouldRefetch(new Date(ist('2026-12-21T15:40:00')).toISOString(), evening), true);
});
