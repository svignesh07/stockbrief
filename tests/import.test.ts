import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRows, matchCompany, normalizeSymbol, parseAmount, parseDate, parseTable, planImport, splitCsv, suggestMapping } from '../src/services/importCsv';
import type { ParsedTable } from '../src/services/importCsv';
import { companyFromListing, createInitialState, reducer } from '../src/services/store';
import { calcPosition } from '../src/services/portfolio';
import type { Company } from '../src/types';

const NOW = Date.parse('2026-12-22T10:00:00Z');
const table = (text: string) => {
  const t = parseTable(text);
  assert.ok(!('error' in t), 'parsed');
  return t as ParsedTable;
};

const ZERODHA_HOLDINGS = `Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.
TCS,10,3200.50,3300,32005,33000,995,3.1,0.5
M&M,5,"1,250.00",3000,6250,15000,8750,10,1
GOLDBEES,100,55.2,60,5520,6000,480,8,0.2
`;
const GROWW = `Stock Name,ISIN,Quantity,Average buy price,Buy value,Closing price,Closing value,Unrealised P&L
Tata Consultancy Services Ltd.,INE467B01029,10,3200.5,32005,3300,33000,995
HDFC BANK LTD,INE040A01034,4,1500,6000,1600,6400,400
`;
const TRADEBOOK = `symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
INFY,INE009A01021,2026-01-05,NSE,EQ,EQ,buy,false,10,1500,1,1,2026-01-05T10:00:00
INFY,INE009A01021,2026-03-05,NSE,EQ,EQ,sell,false,4,1700,2,2,2026-03-05T10:00:00
`;

test('CSV text: quotes, commas inside quotes, doubled quotes, CRLF, BOM and other delimiters', () => {
  assert.deepEqual(splitCsv('\uFEFFa,b\r\n"1,000","say ""hi"""\r\n', ','), [['a', 'b'], ['1,000', 'say "hi"']]);
  const semi = table('Symbol;Qty;Price\nTCS;10;100\n');
  assert.equal(semi.delimiter, ';');
  assert.deepEqual(semi.rows, [['TCS', '10', '100']]);
  assert.equal(table('Symbol\tQty\tPrice\nTCS\t1\t2\n').delimiter, '\t');
  assert.deepEqual(splitCsv('a,b\n\n,\nc,d', ','), [['a', 'b'], ['c', 'd']], 'blank lines are dropped');
});

test('parseTable: refuses empty and oversized files, and spots a file with no header', () => {
  assert.ok('error' in (parseTable('   ') as object));
  assert.ok('error' in (parseTable('Symbol,Qty') as object), 'a header alone has no rows');
  const headerless = table('TCS,10,3200\nINFY,5,1500\n');
  assert.equal(headerless.headerless, true);
  assert.equal(headerless.rows.length, 2);
  assert.deepEqual(headerless.headers, ['Column 1', 'Column 2', 'Column 3']);
});

test('column guesses for common broker layouts', () => {
  const z = table(ZERODHA_HOLDINGS);
  assert.deepEqual(suggestMapping(z.headers), { symbol: 0, quantity: 1, price: 2 }, 'average cost, not LTP or invested');
  const g = table(GROWW);
  const gm = suggestMapping(g.headers);
  assert.equal(gm.name, 0);
  assert.equal(gm.quantity, 2);
  assert.equal(gm.price, 3, 'average buy price, not closing price');
  assert.equal(gm.symbol, undefined);
  const t = table(TRADEBOOK);
  const tm = suggestMapping(t.headers);
  assert.deepEqual([tm.symbol, tm.date, tm.side, tm.quantity, tm.price], [0, 2, 6, 8, 9]);
});

test('amounts and dates in Indian broker formats', () => {
  assert.equal(parseAmount('₹1,23,456.78'), 123456.78);
  assert.equal(parseAmount('Rs. 99'), 99);
  assert.ok(Number.isNaN(parseAmount('abc')));
  assert.ok(Number.isNaN(parseAmount('')));
  assert.equal(parseDate('2026-01-05'), '2026-01-05');
  assert.equal(parseDate('05-01-2026'), '2026-01-05', 'day first');
  assert.equal(parseDate('05/01/26'), '2026-01-05');
  assert.equal(parseDate('5-Jan-2026'), '2026-01-05');
  assert.equal(parseDate('05 January 2026'), '2026-01-05');
  assert.equal(parseDate('2026-01-05T10:15:00'), '2026-01-05');
  assert.equal(parseDate('05/01/2026 10:15'), '2026-01-05');
  assert.equal(parseDate('31-02-2026'), null, 'no such day');
  assert.equal(parseDate('soon'), null);
});

test('symbols: exchange prefixes and series suffixes go, hyphens in the symbol stay', () => {
  assert.equal(normalizeSymbol(' nse:tcs '), 'TCS');
  assert.equal(normalizeSymbol('TCS.NS'), 'TCS');
  assert.equal(normalizeSymbol('TCS-EQ'), 'TCS');
  assert.equal(normalizeSymbol('BAJAJ-AUTO'), 'BAJAJ-AUTO');
  assert.equal(normalizeSymbol('BAJAJ-AUTO-EQ'), 'BAJAJ-AUTO');
});

test('company matching: by symbol, by name, your own list, unlisted, and nothing usable', () => {
  assert.deepEqual(matchCompany('tcs-eq', '', []), { kind: 'symbol', symbol: 'TCS', name: 'Tata Consultancy Services Ltd.' });
  assert.equal(matchCompany('M&M', '', [])?.symbol, 'M&M');
  assert.deepEqual(matchCompany('', 'Tata Consultancy Services Ltd.', []), { kind: 'name', symbol: 'TCS', name: 'Tata Consultancy Services Ltd.' });
  assert.equal(matchCompany('', 'HDFC BANK LTD', [])?.symbol, 'HDFCBANK');
  assert.equal(matchCompany('', 'Mahindra and Mahindra Limited', [])?.symbol, 'M&M', '"and" for "&"');
  assert.equal(matchCompany('', 'Tata Consultancy', [])?.symbol, 'TCS', 'a unique start of the name');
  assert.equal(matchCompany('MYCO', 'My Co', [{ symbol: 'MYCO', name: 'My Co' }])?.kind, 'existing');
  const etf = matchCompany('GOLDBEES', 'Gold ETF', []);
  assert.deepEqual(etf, { kind: 'unlisted', symbol: 'GOLDBEES', name: 'Gold ETF' });
  assert.equal(matchCompany('some words here', '', []), null);
  assert.equal(matchCompany('', '', []), null);
});

test('rows: understood values, and what blocks a row', () => {
  const t = table(`Symbol,Qty,Price,Date,Side
TCS,10,100,05-01-2026,Buy
TCS,0,100,,
TCS,5,abc,,
,3,10,,
INFY,2,10,2099-01-01,
INFY,2,10,garbage,
INFY,2,10,2026-01-02,hold
INFY,3,"1,500",2026-02-02,SELL
`);
  const rows = buildRows(t, suggestMapping(t.headers), [], NOW);
  assert.deepEqual(rows.map((r) => r.errors.length > 0), [false, true, true, true, true, false, true, false]);
  assert.equal(rows[0]?.date, '2026-01-05');
  assert.match(rows[1]?.errors[0] ?? '', /Quantity/);
  assert.match(rows[2]?.errors[0] ?? '', /Price/);
  assert.match(rows[3]?.errors.join(' ') ?? '', /not recognised/);
  const nameOnly = table('Stock Name,Quantity,Price\nSome Unlisted Fund,5,10\n');
  assert.match(buildRows(nameOnly, suggestMapping(nameOnly.headers), [], NOW)[0]?.errors[0] ?? '', /no symbol column/);
  assert.match(rows[4]?.errors[0] ?? '', /future/);
  assert.match(rows[5]?.warnings[0] ?? '', /imported without a date/);
  assert.equal(rows[5]?.date, '');
  assert.match(rows[6]?.errors[0] ?? '', /not buy or sell/);
  assert.equal(rows[7]?.side, 'SELL');
  assert.equal(rows[7]?.price, 1500);
  assert.equal(rows[0]?.line, 2);
});

test('a holdings export: matched, listed or not, with the warnings a reader needs', () => {
  const t = table(ZERODHA_HOLDINGS);
  const rows = buildRows(t, suggestMapping(t.headers), [], NOW);
  assert.deepEqual(rows.map((r) => [r.match?.symbol, r.quantity, r.price, r.side]), [['TCS', 10, 3200.5, 'BUY'], ['M&M', 5, 1250, 'BUY'], ['GOLDBEES', 100, 55.2, 'BUY']]);
  assert.equal(rows[0]?.warnings.length, 0);
  assert.match(rows[2]?.warnings[0] ?? '', /Not in the NIFTY 500/);
  const g = table(GROWW);
  const gr = buildRows(g, suggestMapping(g.headers), [], NOW);
  assert.deepEqual(gr.map((r) => r.match?.symbol), ['TCS', 'HDFCBANK']);
  assert.match(gr[0]?.warnings[0] ?? '', /Matched by name to TCS/);
});

test('plan: a trades file imports purchases then sales, and the shares left are right', () => {
  const t = table(TRADEBOOK);
  const plan = planImport(buildRows(t, suggestMapping(t.headers), [], NOW), [], 'add');
  assert.equal(plan.companies.length, 1);
  assert.equal(plan.newCompanies, 1);
  assert.equal(plan.added, 2);
  const txs = plan.companies[0]!.txs;
  assert.deepEqual(txs.map((x) => x.side ?? 'BUY'), ['BUY', 'SELL']);
  const pos = calcPosition(txs);
  assert.equal(pos.quantity, 6);
  assert.equal(pos.realized, 800);
});

test('plan: exact duplicates are skipped, so importing the same file twice changes nothing', () => {
  const t = table(ZERODHA_HOLDINGS);
  const rows = buildRows(t, suggestMapping(t.headers), [], NOW);
  let state = createInitialState();
  const first = planImport(rows, state.companies, 'add');
  assert.equal(first.added, 3);
  state = reducer(state, { type: 'portfolio/import', plan: first });
  const second = planImport(buildRows(t, suggestMapping(t.headers), state.companies, NOW), state.companies, 'add');
  assert.equal(second.added, 0);
  assert.equal(second.duplicates, 3);
  assert.equal(second.companies.length, 0);
});

test('plan: a sale larger than the shares held is left out and reported', () => {
  const t = table(`Symbol,Date,Side,Qty,Price
TCS,2026-01-01,buy,5,100
TCS,2026-02-01,sell,8,150
TCS,2026-02-02,sell,2,150
`);
  const plan = planImport(buildRows(t, suggestMapping(t.headers), [], NOW), [], 'add');
  assert.equal(plan.skipped.length, 1);
  assert.equal(plan.skipped[0]?.line, 3);
  assert.equal(plan.added, 2);
  assert.equal(calcPosition(plan.companies[0]!.txs).oversold, 0);
});

test('plan: "replace" starts the companies in the file afresh, and counts what goes', () => {
  let state = createInitialState();
  state = reducer(state, { type: 'company/add', company: { ...companyFromListing('TCS', 'Tata Consultancy Services Ltd.', 'OWNED'), id: 'tcs', transactions: [{ id: 'old1', date: '2025-01-01', quantity: 3, price: 90 }, { id: 'old2', date: '2025-02-01', quantity: 2, price: 95 }] } as Company });
  const t = table('Symbol,Qty,Avg price\nTCS,10,3200\n');
  const plan = planImport(buildRows(t, suggestMapping(t.headers), state.companies, NOW), state.companies, 'replace');
  assert.equal(plan.replaced, 2);
  state = reducer(state, { type: 'portfolio/import', plan });
  const tcs = state.companies.find((c) => c.id === 'tcs');
  assert.equal(tcs?.transactions.length, 1);
  assert.equal(calcPosition(tcs!.transactions).quantity, 10);
});

test('applying a plan: new companies are owned, a watched company becomes owned, ids stay unique', () => {
  let state = createInitialState();
  state = reducer(state, { type: 'company/add', company: { ...companyFromListing('INFY', 'Infosys Ltd.', 'WATCHLIST'), id: 'infy' } as Company });
  const t = table('Symbol,Qty,Price\nINFY,4,1500\nTCS,10,3200\nGOLDBEES,5,55\n');
  const plan = planImport(buildRows(t, suggestMapping(t.headers), state.companies, NOW), state.companies, 'add');
  assert.equal(plan.newCompanies, 2);
  state = reducer(state, { type: 'portfolio/import', plan });
  assert.equal(state.companies.length, 3);
  assert.ok(state.companies.every((c) => c.status === 'OWNED'));
  assert.equal(new Set(state.companies.map((c) => c.id)).size, 3);
  assert.equal(state.companies.find((c) => c.id === 'infy')?.transactions.length, 1);
  assert.ok(state.companies.every((c) => c.transactions.every((x) => x.id)));
});
