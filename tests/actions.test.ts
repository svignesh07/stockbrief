import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildActions, parseSplits } from '../scripts/fetch-actions';
import { adviceFor, describeAction, parseActionsFile, purchasesBefore, recentActions, shareFactor } from '../src/services/actions';

const NOW = Date.parse('2026-12-21T10:00:00Z');
const chart = (splits: Record<string, unknown> | null) => ({ chart: { result: [{ events: splits ? { splits } : undefined }] } });
const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);

test('parseSplits reads Yahoo split events, newest first, and skips bad ones', () => {
  const out = parseSplits(
    chart({
      a: { date: ts('2026-10-01T04:00:00Z'), numerator: 2, denominator: 1 },
      b: { date: ts('2026-11-20T04:00:00Z'), numerator: 4, denominator: 3 },
      c: { date: ts('2026-11-25T04:00:00Z'), numerator: 1, denominator: 1 },
      d: { numerator: 2, denominator: 1 },
    })
  );
  assert.deepEqual(out.map((x) => x.date), ['2026-11-20', '2026-10-01']);
  assert.deepEqual(parseSplits(chart(null)), []);
  assert.deepEqual(parseSplits({ chart: { result: null } }), []);
  assert.deepEqual(parseSplits('nonsense'), []);
});

const opts = async (extra: object = {}) => ({ outFile: join(await mkdtemp(join(tmpdir(), 'sb-act-')), 'actions.json'), now: () => NOW, sleep: async () => {}, log: false, ...extra });

test('buildActions writes recent actions only and makes one request per company', async () => {
  const o = await opts({
    symbols: ['AAA', 'BBB', 'CCC'],
    fetchJson: async (s: string) => ({
      status: s === 'CCC' ? 404 : 200,
      json: s === 'AAA' ? chart({ x: { date: ts('2026-11-20T04:00:00Z'), numerator: 2, denominator: 1 }, old: { date: ts('2025-01-01T04:00:00Z'), numerator: 2, denominator: 1 } }) : chart(null),
    }),
  });
  const r = await buildActions(o);
  assert.equal(r.requests, 3);
  const f = JSON.parse(await readFile(o.outFile, 'utf8'));
  assert.deepEqual(Object.keys(f.actions), ['AAA']);
  assert.equal(f.actions.AAA.length, 1, 'the action older than 180 days is dropped');
});

test('buildActions skips when the stored file is under 20 hours old, unless forced', async () => {
  const o = await opts({ symbols: ['AAA'] });
  await writeFile(o.outFile, JSON.stringify({ generatedAt: new Date(NOW - 3600e3).toISOString(), actions: {} }));
  let calls = 0;
  const fetchJson = async () => (calls++, { status: 200, json: chart(null) });
  const r = await buildActions({ ...o, fetchJson });
  assert.equal(r.skipped, true);
  assert.equal(calls, 0);
  await buildActions({ ...o, fetchJson, force: true });
  assert.equal(calls, 1);
});

test('buildActions stops at the first throttling answer and keeps earlier knowledge', async () => {
  const o = await opts({ symbols: ['AAA', 'BBB', 'CCC'] });
  await writeFile(o.outFile, JSON.stringify({ generatedAt: new Date(NOW - 48 * 3600e3).toISOString(), actions: { CCC: [{ date: '2026-11-01', numerator: 2, denominator: 1 }] } }));
  let calls = 0;
  const r = await buildActions({ ...o, fetchJson: async () => (++calls === 2 ? { status: 429, json: null } : { status: 200, json: chart(null) }) });
  assert.equal(calls, 2);
  assert.equal(r.requests, 2);
  const f = JSON.parse(await readFile(o.outFile, 'utf8'));
  assert.ok(f.actions.CCC, 'a symbol it never reached keeps its previous entry');
});

test('buildActions leaves the old file alone when nothing came back', async () => {
  const o = await opts({ symbols: ['AAA'] });
  await writeFile(o.outFile, JSON.stringify({ generatedAt: new Date(NOW - 48 * 3600e3).toISOString(), actions: { AAA: [{ date: '2026-11-01', numerator: 2, denominator: 1 }] } }));
  const r = await buildActions({ ...o, fetchJson: async () => ({ status: 429, json: null }) });
  assert.equal(r.ok, false);
  assert.ok(JSON.parse(await readFile(o.outFile, 'utf8')).actions.AAA);
});

const file = parseActionsFile({ generatedAt: '2026-12-20T00:00:00Z', actions: { TCS: [{ date: '2026-11-20', numerator: 2, denominator: 1 }, { date: '2026-02-01', numerator: 2, denominator: 1 }], BAD: [{ date: 'x', numerator: 2, denominator: 1 }, { date: '2026-11-20', numerator: 3, denominator: 3 }] } });

test('parseActionsFile drops malformed entries; recentActions keeps the last 90 days', () => {
  assert.ok(file);
  assert.equal(file!.actions.BAD, undefined);
  assert.equal(recentActions(file, 'tcs', NOW).length, 1);
  assert.equal(recentActions(file, 'TCS', NOW, 365).length, 2);
  assert.equal(recentActions(null, 'TCS', NOW).length, 0);
  assert.equal(parseActionsFile('x'), null);
});

test('describeAction, shareFactor and the advice mention only purchases that predate the action', () => {
  const a = { date: '2026-11-20', numerator: 2, denominator: 1 };
  assert.equal(describeAction(a), '2:1 split or bonus');
  assert.equal(describeAction({ date: '2026-11-20', numerator: 1, denominator: 5 }), '1:5 consolidation');
  assert.equal(shareFactor({ date: 'x', numerator: 4, denominator: 3 }).toFixed(3), '1.333');
  const company = { transactions: [{ id: '1', date: '2026-10-01', quantity: 10, price: 100 }, { id: '2', date: '2026-12-01', quantity: 5, price: 55 }, { id: '3', date: '', quantity: 1, price: 90 }] };
  assert.equal(purchasesBefore(company, a), 2, 'the dated-before one and the undated one');
  assert.match(adviceFor(company, a), /2 of your purchases were recorded before it/);
  assert.match(adviceFor(company, a), /multiply the quantity by 2/);
  assert.doesNotMatch(adviceFor({ transactions: [] }, a), /purchases/);
});
