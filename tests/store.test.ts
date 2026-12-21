import test from 'node:test';
import { createDefaultCompanies } from '../src/data/defaultCompanies';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY,
  CORRUPT_BACKUP_KEY,
  createInitialState,
  exportJson,
  loadState,
  parseImport,
  reducer,
  resetStorage,
  sanitizeState,
  saveState,
  type KeyValueStorage,
} from '../src/services/store';

class MemoryStorage implements KeyValueStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

/** Initial state is empty; these tests need a few companies to work on. */
const seeded = () => ({ ...createInitialState(), companies: createDefaultCompanies() });

test('a new user follows nothing: the initial state is empty', () => {
  assert.deepEqual(createInitialState().companies, []);
});

const newCo = { name: 'Test Co', symbol: 'TESTCO', exchange: 'NSE' as const, status: 'WATCHLIST' as const, aliases: [], industryKeywords: [], thesis: '', horizon: '', notes: '', transactions: [] };

test('add / remove companies', () => {
  let s = createInitialState();
  assert.equal(s.companies.length, 0);
  s = reducer(s, { type: 'company/add', company: newCo });
  assert.equal(s.companies.length, 1);
  const added = s.companies.find((c) => c.symbol === 'TESTCO')!;
  assert.equal(added.id, 'testco');
  s = reducer(s, { type: 'company/remove', id: added.id });
  assert.equal(s.companies.length, 0);
  assert.ok(!s.companies.some((c) => c.symbol === 'TESTCO'));
});

test('ids stay unique when adding the same symbol on another exchange', () => {
  let s = createInitialState();
  s = reducer(s, { type: 'company/add', company: newCo });
  s = reducer(s, { type: 'company/add', company: { ...newCo, exchange: 'BSE' } });
  assert.equal(new Set(s.companies.map((c) => c.id)).size, s.companies.length);
});

test('owned / watchlist status, thesis, notes, horizon edits', () => {
  let s = seeded();
  s = reducer(s, { type: 'company/setStatus', id: 'idea', status: 'OWNED' });
  assert.equal(s.companies.find((c) => c.id === 'idea')!.status, 'OWNED');
  s = reducer(s, { type: 'company/update', id: 'idea', patch: { thesis: 'AGR relief', horizon: '3 years', notes: 'n' } });
  const c = s.companies.find((x) => x.id === 'idea')!;
  assert.deepEqual([c.thesis, c.horizon, c.notes], ['AGR relief', '3 years', 'n']);
});

test('multiple transactions can be added, edited and removed', () => {
  let s = seeded();
  s = reducer(s, { type: 'tx/add', companyId: 'mahabank', tx: { date: '2025-01-02', quantity: 10, price: 100 } });
  let c = s.companies[0]!;
  assert.equal(c.transactions.length, 1);
  const txId = c.transactions[0]!.id;
  s = reducer(s, { type: 'tx/update', companyId: 'mahabank', txId, patch: { quantity: 20 } });
  assert.equal(s.companies[0]!.transactions[0]!.quantity, 20);
  s = reducer(s, { type: 'tx/remove', companyId: 'mahabank', txId });
  c = s.companies[0]!;
  assert.equal(c.transactions.length, 0);
});

test('localStorage persistence round-trip', () => {
  const storage = new MemoryStorage();
  let s = createInitialState();
  s = reducer(s, { type: 'company/add', company: newCo });
  s = reducer(s, { type: 'prefs/set', patch: { theme: 'dark', demoMode: true } });
  s = reducer(s, { type: 'read/mark', ids: ['a', 'b'], read: true });
  s = reducer(s, {
    type: 'story/toggleSaved',
    eventId: 'ev1',
    story: { itemIds: ['a'], headline: 'h', url: 'https://x.test', sourceName: 'S', publishedAt: '2025-01-01T00:00:00.000Z', symbols: ['IDEA'], savedAt: '2025-01-02T00:00:00.000Z', demo: false },
  });
  assert.equal(saveState(storage, s), true);
  const loaded = loadState(storage);
  assert.deepEqual(loaded, s);
});

test('empty storage -> nothing followed; corrupt storage -> empty + backup', () => {
  const storage = new MemoryStorage();
  assert.equal(loadState(storage).companies.length, 0);
  storage.setItem(STORAGE_KEY, '{not json');
  const s = loadState(storage);
  assert.equal(s.companies.length, 0);
  assert.equal(storage.getItem(CORRUPT_BACKUP_KEY), '{not json');
});

test('storage that throws (quota/private mode) does not crash', () => {
  const bad: KeyValueStorage = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('quota');
    },
    removeItem() {
      throw new Error('denied');
    },
  };
  assert.equal(loadState(bad).companies.length, 0);
  assert.equal(saveState(bad, createInitialState()), false);
  resetStorage(bad); // must not throw
});

test('export -> import round trip', () => {
  let s = seeded();
  s = reducer(s, { type: 'company/update', id: 'mahabank', patch: { thesis: 'PSU re-rating' } });
  const json = exportJson(s, new Date('2025-01-01T00:00:00Z'));
  const r = parseImport(json);
  assert.ok(r.ok);
  if (r.ok) assert.deepEqual(r.state, s);
});

test('import rejects junk and sanitises bad fields', () => {
  assert.equal(parseImport('nope').ok, false);
  assert.equal(parseImport('{"app":"Other"}').ok, false);
  assert.equal(parseImport(JSON.stringify({ app: 'StockBrief', state: { companies: 'x' } })).ok, false);
  const r = parseImport(
    JSON.stringify({
      app: 'StockBrief',
      state: {
        companies: [
          { name: 'Good', symbol: 'good', transactions: [{ quantity: 5, price: 10 }, { quantity: -1, price: 10 }, { quantity: 'x', price: 1 }] },
          { name: '', symbol: 'BAD' },
          'garbage',
        ],
        prefs: { theme: 'neon', demoMode: 'yes' },
      },
    })
  );
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.state.companies.length, 1);
    assert.equal(r.state.companies[0]!.symbol, 'GOOD');
    assert.equal(r.state.companies[0]!.transactions.length, 1);
    assert.equal(r.state.prefs.theme, 'system');
    assert.equal(r.state.prefs.demoMode, false);
  }
});

test('reset wipes everything and clears storage', () => {
  let s = seeded();
  s = reducer(s, { type: 'company/add', company: newCo });
  s = reducer(s, { type: 'company/update', id: 'mahabank', patch: { thesis: 'keep me' } });
  s = reducer(s, { type: 'data/reset' });
  assert.deepEqual(s, createInitialState());

  const storage = new MemoryStorage();
  saveState(storage, s);
  storage.setItem('stockbrief:news-cache:v1', '{}');
  resetStorage(storage);
  assert.equal(storage.map.size, 0);
});

test('leftover sample purchases from older versions are dropped on load', () => {
  const state = sanitizeState({
    companies: [
      { id: 'a', name: 'Alpha', symbol: 'ALPHA', status: 'OWNED', transactions: [{ id: 't1', date: '', quantity: 10, price: 100, isSample: true }] },
      { id: 'b', name: 'Beta', symbol: 'BETA', status: 'OWNED', transactions: [{ id: 't2', date: '', quantity: 5, price: 50 }] },
      { id: 'c', name: 'Gamma', symbol: 'GAMMA', status: 'OWNED', transactions: [] },
    ],
  })!;
  const [a, b, c] = state.companies;
  assert.equal(a!.status, 'WATCHLIST');
  assert.equal(a!.transactions.length, 0);
  assert.equal(b!.status, 'OWNED'); // the user's own purchase is untouched
  assert.equal(b!.transactions.length, 1);
  assert.equal(c!.status, 'OWNED'); // owned with no purchases at all: the user's choice, left alone
});

test('companyFromListing builds a company with the requested status and no purchases', async () => {
  const { companyFromListing } = await import('../src/services/store');
  const c = companyFromListing('mahabank', 'Bank of Maharashtra Ltd.', 'OWNED');
  assert.equal(c.symbol, 'MAHABANK');
  assert.equal(c.name, 'Bank of Maharashtra');
  assert.equal(c.status, 'OWNED');
  assert.deepEqual(c.aliases, ['Bank of Maharashtra', 'Bank of Maharashtra Ltd.']);
  assert.equal(c.transactions.length, 0);
});
