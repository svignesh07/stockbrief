import test from 'node:test';
import assert from 'node:assert/strict';
import { cooldownHours, isThrottleSignal, jitter, LIMITS, planRun, runGate, shardFile } from '../src/news/schedule';
import type { ShardEntry } from '../src/news/schedule';

const NOW = Date.parse('2026-12-21T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600e3).toISOString();
const entry = (h: number): ShardEntry => ({ file: 'x.json', fetchedAt: hoursAgo(h), count: 3 });
const universe = Array.from({ length: 500 }, (_, i) => `S${i}`);

test('shard file names are safe and deterministic', () => {
  assert.equal(shardFile('tcs'), 'TCS.json');
  assert.equal(shardFile('M&M'), 'M_M.json');
  assert.equal(shardFile('BAJAJ-AUTO'), 'BAJAJ-AUTO.json');
});

test('a run never exceeds its budget, and starts with never-searched companies', () => {
  const plan = planRun({ universe, index: { companies: {} }, now: NOW });
  assert.equal(plan.length, LIMITS.budget);
  assert.deepEqual(plan.slice(0, 3), ['S0', 'S1', 'S2']);
  assert.equal(new Set(plan).size, plan.length);
});

test('rotation: every company is covered within ceil(500 / budget) runs', () => {
  const index = { companies: {} as Record<string, ShardEntry> };
  let now = NOW;
  const covered = new Set<string>();
  let runs = 0;
  while (covered.size < universe.length && runs < 100) {
    for (const s of planRun({ universe, index, now })) {
      index.companies[s] = { file: `${s}.json`, fetchedAt: new Date(now).toISOString(), count: 1 };
      covered.add(s);
    }
    now += 3 * 3600e3; // the next scheduled run
    runs++;
  }
  assert.equal(covered.size, 500);
  assert.equal(runs, Math.ceil(500 / LIMITS.budget)); // 25 runs of 20 for one provider; two providers halve that
});

test('companies searched recently are skipped; the stalest come first', () => {
  const index = { companies: { A: entry(1), B: entry(30), C: entry(10), D: entry(7) } };
  const plan = planRun({ universe: ['A', 'B', 'C', 'D'], index, now: NOW });
  assert.deepEqual(plan, ['B', 'C', 'D']); // A is only 1 h old
});

test('priority companies go first but may use only half the budget', () => {
  const priority = Array.from({ length: 100 }, (_, i) => `S${400 + i}`);
  const plan = planRun({ universe, priority, index: { companies: {} }, now: NOW, budget: 20 });
  assert.equal(plan.length, 20);
  assert.equal(plan.slice(0, 10).every((s) => priority.includes(s)), true);
  assert.ok(plan.includes('S0')); // the long tail still progresses
});

test('priority companies that are fresh are not re-searched', () => {
  const plan = planRun({ universe: ['A', 'B'], priority: ['A'], index: { companies: { A: entry(1) } }, now: NOW });
  assert.deepEqual(plan, ['B']);
});

test('back-off doubles: 6, 12, 24, 48 hours and stays at 48', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(cooldownHours), [6, 12, 24, 48, 48, 48]);
});

test('the gate blocks during a cool-down and between back-to-back automatic runs', () => {
  assert.equal(runGate({ cooldownUntil: new Date(NOW + 3600e3).toISOString(), lastRunAt: null }, NOW, true).run, false); // even manual runs respect a cool-down
  assert.equal(runGate({ cooldownUntil: null, lastRunAt: hoursAgo(1) }, NOW).run, false);
  assert.equal(runGate({ cooldownUntil: null, lastRunAt: hoursAgo(1) }, NOW, true).run, true); // a manual run may go
  assert.equal(runGate({ cooldownUntil: null, lastRunAt: hoursAgo(3) }, NOW).run, true);
  assert.equal(runGate({ cooldownUntil: new Date(NOW - 1000).toISOString(), lastRunAt: null }, NOW).run, true); // cool-down over
});

test('throttling is recognised from the status or from a block page served as 200', () => {
  assert.equal(isThrottleSignal(429, ''), true);
  assert.equal(isThrottleSignal(503, ''), true);
  assert.equal(isThrottleSignal(403, ''), true);
  assert.equal(isThrottleSignal(200, '<html><body>Our systems have detected unusual traffic</body></html>'), true);
  assert.equal(isThrottleSignal(200, '<?xml version="1.0"?><rss version="2.0"><channel></channel></rss>'), false);
  assert.equal(isThrottleSignal(200, '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"></feed>'), false);
  assert.equal(isThrottleSignal(500, ''), false); // a plain failure is not a rate-limit signal
});

test('jitter stays inside its bounds', () => {
  assert.equal(jitter(LIMITS.delayMinMs, LIMITS.delayMaxMs, () => 0), LIMITS.delayMinMs);
  assert.equal(jitter(LIMITS.delayMinMs, LIMITS.delayMaxMs, () => 1), LIMITS.delayMaxMs);
  for (let i = 0; i < 50; i++) {
    const j = jitter();
    assert.ok(j >= LIMITS.delayMinMs && j <= LIMITS.delayMaxMs);
  }
});

test('failoverExtra: spends the pool but never past the ceiling', async () => {
  const { failoverExtra } = await import('../src/news/schedule');
  assert.equal(failoverExtra(20, 44, 26), 6);
  assert.equal(failoverExtra(44, 20, 60), 16);
  assert.equal(failoverExtra(44, 0, 60), 0);
  assert.equal(failoverExtra(30, 10, 26), 0, 'already above the ceiling');
});

test('planRun ignores priority symbols that are not in the universe', async () => {
  const { planRun } = await import('../src/news/schedule');
  const plan = planRun({ universe: ['TCS', 'INFY'], priority: ['SWIGGY', 'TCS'], index: { companies: {} }, now: Date.now(), budget: 5 });
  assert.deepEqual(plan, ['TCS', 'INFY']);
});
