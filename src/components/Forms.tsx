import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Company, Exchange } from '../types';
import { NIFTY500 } from '../data/nifty500';
import { validateCompany, validateTransaction } from '../services/portfolio';
import type { ValidTransaction } from '../services/portfolio';
import { companyFromForm } from '../services/store';
import { Modal } from './Modal';

interface CompanyFormProps {
  existing: Company[];
  onSave: (c: Omit<Company, 'id'>) => void;
  onClose: () => void;
}

/** Adds a company that is not in the NIFTY 500 list to the watchlist. Companies are not edited afterwards: remove and re-add. */
export function CompanyFormModal({ existing, onSave, onClose }: CompanyFormProps) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [exchange, setExchange] = useState<Exchange>('NSE');
  const [website, setWebsite] = useState('');
  const [aliases, setAliases] = useState('');
  const [keywords, setKeywords] = useState('');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const err = validateCompany({ name, symbol, exchange }, existing);
    if (err) {
      setError(err);
      return;
    }
    onSave(companyFromForm({ name, symbol, exchange, status: 'WATCHLIST', aliases, industryKeywords: keywords, website }));
    onClose();
  }

  return (
    <Modal title="Add a company to your watchlist" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div>
          <label className="label" htmlFor="co-name">
            Company name
          </label>
          <input id="co-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" autoFocus />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="label" htmlFor="co-symbol">
              Symbol
            </label>
            <input id="co-symbol" className="input uppercase" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="Exchange symbol" />
          </div>
          <div>
            <label className="label" htmlFor="co-ex">
              Exchange
            </label>
            <select id="co-ex" className="input" value={exchange} onChange={(e) => setExchange(e.target.value as Exchange)}>
              <option value="NSE">NSE</option>
              <option value="BSE">BSE</option>
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="co-web">
            Website (only used to show the logo, optional)
          </label>
          <input id="co-web" className="input" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="Website (optional)" inputMode="url" autoCapitalize="none" />
        </div>
        <div>
          <label className="label" htmlFor="co-alias">
            Other names used in news (comma-separated, optional)
          </label>
          <input id="co-alias" className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="Other names, separated by commas" />
        </div>
        <div>
          <label className="label" htmlFor="co-kw">
            Sector keywords for industry news (comma-separated, optional)
          </label>
          <input id="co-kw" className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="Topics to watch, separated by commas" />
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Add to watchlist
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface HoldingFormProps {
  /** Companies already in the app (watchlist or portfolio); they are offered first. */
  existing: Company[];
  onSave: (v: { symbol: string; name: string; tx: { date: string; quantity: number; price: number } }) => void;
  onClose: () => void;
}

/** Portfolio: pick a company, then record the purchase. */
export function HoldingFormModal({ existing, onSave, onClose }: HoldingFormProps) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<{ symbol: string; name: string } | null>(null);
  const [date, setDate] = useState('');
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [error, setError] = useState<string | null>(null);

  const options = useMemo(() => {
    const out = new Map<string, { symbol: string; name: string; hay: string }>();
    for (const c of existing) out.set(c.symbol.toUpperCase(), { symbol: c.symbol, name: c.name, hay: `${c.symbol} ${c.name}`.toLowerCase() });
    for (const [sym, name] of NIFTY500) if (!out.has(sym.toUpperCase())) out.set(sym.toUpperCase(), { symbol: sym, name, hay: `${sym} ${name}`.toLowerCase() });
    return [...out.values()];
  }, [existing]);
  const needle = q.trim().toLowerCase();
  const results = needle ? options.filter((o) => o.hay.includes(needle)).slice(0, 8) : [];

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!picked) {
      setError('Choose the company you bought.');
      return;
    }
    const r = validateTransaction({ date, quantity, price });
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onSave({ ...picked, tx: r.value });
    onClose();
  }

  return (
    <Modal title="Add a holding" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        {picked ? (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-rule px-3 py-2 dark:border-line-dark">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{picked.name}</div>
              <div className="muted text-xs">{picked.symbol}</div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(null)}>
              Change
            </button>
          </div>
        ) : (
          <div>
            <label className="label" htmlFor="hold-search">
              Company (search by name or symbol)
            </label>
            <input id="hold-search" className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by company name or symbol" autoFocus autoComplete="off" />
            {needle && (
              <ul className="mt-1 divide-y divide-rule overflow-hidden rounded-lg border border-rule dark:divide-line-dark dark:border-line-dark">
                {results.map((o) => (
                  <li key={o.symbol}>
                    <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-black/5 dark:hover:bg-white/5" onClick={() => setPicked({ symbol: o.symbol, name: o.name })}>
                      <span className="truncate">{o.name}</span>
                      <span className="muted shrink-0 text-xs">{o.symbol}</span>
                    </button>
                  </li>
                ))}
                {!results.length && <li className="muted px-3 py-2 text-sm">Not found. Add it from Discover first (&ldquo;Add a company that isn&apos;t listed&rdquo;), then come back.</li>}
              </ul>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="hold-qty">
              Quantity (shares)
            </label>
            <input id="hold-qty" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Number of shares" />
          </div>
          <div>
            <label className="label" htmlFor="hold-price">
              Price per share (INR)
            </label>
            <input id="hold-price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price per share" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="hold-date">
            Purchase date (optional)
          </label>
          <input id="hold-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <p className="muted">This is your own purchase record. It is not linked to any broker and is never uploaded.</p>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save holding
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface TxFormProps {
  initial?: { date: string; quantity: number; price: number };
  /** 'SELL' records a sale of shares you hold; the default is a purchase. */
  side?: 'BUY' | 'SELL';
  /** Extra check for a sale (does it sell more than you hold?): returns an error message or null. */
  check?: (v: ValidTransaction) => string | null;
  onSave: (v: ValidTransaction) => void;
  onClose: () => void;
}

export function TransactionFormModal({ initial, side = 'BUY', check, onSave, onClose }: TxFormProps) {
  const sale = side === 'SELL';
  const [date, setDate] = useState(initial?.date ?? '');
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity) : '');
  const [price, setPrice] = useState(initial ? String(initial.price) : '');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = validateTransaction({ date, quantity, price, side });
    if (!r.ok) {
      setError(r.error);
      return;
    }
    const problem = check?.(r.value) ?? null;
    if (problem) {
      setError(problem);
      return;
    }
    onSave(r.value);
    onClose();
  }

  return (
    <Modal title={sale ? (initial ? 'Edit sale' : 'Record a sale') : initial ? 'Edit purchase' : 'Add purchase'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="tx-qty">
              {sale ? 'Shares sold' : 'Quantity (shares)'}
            </label>
            <input id="tx-qty" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Number of shares" autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="tx-price">
              {sale ? 'Sale price per share (INR)' : 'Price per share (INR)'}
            </label>
            <input id="tx-price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={sale ? 'Price you sold at' : 'Price per share'} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="tx-date">
            {sale ? 'Sale date (optional)' : 'Purchase date (optional)'}
          </label>
          <input id="tx-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <p className="muted">
          {sale
            ? 'This is your own record. The oldest shares you bought are treated as sold first, which sets the cost and the realized gain. It is not linked to any broker and is never uploaded.'
            : 'This is your own purchase record. It is not linked to any broker and is never uploaded.'}
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            {sale ? 'Save sale' : 'Save purchase'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
