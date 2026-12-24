import test from 'node:test';
import assert from 'node:assert/strict';
import { calcPosition, portfolioTotals, validateTransaction, validateCompany } from '../src/services/portfolio';
import { createDefaultCompanies } from '../src/data/defaultCompanies';

test('defaults ship no holdings: everything is watchlist-only with no transactions', () => {
  const cs = createDefaultCompanies();
  assert.deepEqual(cs.map((c) => c.symbol), ['MAHABANK', 'OLAELEC', 'ATHERENERG', 'IDEA']);
  assert.ok(cs.every((c) => c.status === 'WATCHLIST' && c.transactions.length === 0));
  assert.equal(portfolioTotals(cs).holdings, 0);
});

test('weighted average across multiple purchases', () => {
  const p = calcPosition([
    { quantity: 50, price: 93.83 },
    { quantity: 100, price: 110.2 },
  ]);
  assert.equal(p.quantity, 150);
  assert.equal(p.invested, 4691.5 + 11020);
  assert.equal(p.averagePrice, Math.round(((4691.5 + 11020) / 150) * 100) / 100);
  assert.equal(p.averagePrice, 104.74);
});

test('no floating point drift', () => {
  const p = calcPosition([
    { quantity: 3, price: 0.1 },
    { quantity: 3, price: 0.2 },
  ]);
  assert.equal(p.invested, 0.9);
});

test('empty and invalid transactions are ignored', () => {
  assert.deepEqual(calcPosition([]), { quantity: 0, invested: 0, averagePrice: 0, transactionCount: 0, realized: 0, soldQuantity: 0, proceeds: 0, oversold: 0 });
  const p = calcPosition([
    { quantity: 0, price: 10 },
    { quantity: -5, price: 10 },
    { quantity: 5, price: NaN },
    { quantity: 10, price: 20 },
  ]);
  assert.equal(p.quantity, 10);
  assert.equal(p.averagePrice, 20);
});

test('portfolio totals only count owned companies', () => {
  const cs = createDefaultCompanies();
  cs[0]!.status = 'OWNED';
  cs[0]!.transactions = [{ id: 'o', date: '', quantity: 50, price: 100 }];
  cs[1]!.transactions = [{ id: 'x', date: '', quantity: 10, price: 50 }]; // watchlist, must be ignored
  const t = portfolioTotals(cs);
  assert.equal(t.holdings, 1);
  assert.equal(t.totalShares, 50);
  assert.equal(t.totalInvested, 5000);
});

test('transaction validation', () => {
  assert.equal(validateTransaction({ date: '', quantity: '10', price: '99.5' }).ok, true);
  assert.equal(validateTransaction({ date: '', quantity: '0', price: '99.5' }).ok, false);
  assert.equal(validateTransaction({ date: '', quantity: 'abc', price: '99.5' }).ok, false);
  assert.equal(validateTransaction({ date: '', quantity: '1', price: '-2' }).ok, false);
  assert.equal(validateTransaction({ date: '2999-01-01', quantity: '1', price: '2' }).ok, false);
  assert.equal(validateTransaction({ date: 'not a date', quantity: '1', price: '2' }).ok, false);
});

test('company validation rejects duplicates and bad symbols', () => {
  const cs = createDefaultCompanies();
  assert.equal(validateCompany({ name: 'X Corp', symbol: 'xyz', exchange: 'NSE' }, cs), null);
  assert.match(validateCompany({ name: 'Another', symbol: 'idea', exchange: 'NSE' }, cs) ?? '', /already/);
  assert.ok(validateCompany({ name: 'A', symbol: 'ABC', exchange: 'NSE' }, cs));
  assert.ok(validateCompany({ name: 'Abc', symbol: 'bad symbol!', exchange: 'NSE' }, cs));
  // editing the same company is allowed to keep its own symbol
  assert.equal(validateCompany({ name: 'Vodafone Idea', symbol: 'IDEA', exchange: 'NSE' }, cs, 'idea'), null);
});
