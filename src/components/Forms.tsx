import { useState } from 'react';
import type { FormEvent } from 'react';
import type { Company, Exchange, HoldingStatus } from '../types';
import { validateCompany, validateTransaction } from '../services/portfolio';
import { companyFromForm } from '../services/store';
import { Modal } from './Modal';

interface CompanyFormProps {
  existing: Company[];
  editing?: Company;
  onSave: (c: Omit<Company, 'id'>, editingId?: string) => void;
  onClose: () => void;
}

export function CompanyFormModal({ existing, editing, onSave, onClose }: CompanyFormProps) {
  const [name, setName] = useState(editing?.name ?? '');
  const [symbol, setSymbol] = useState(editing?.symbol ?? '');
  const [exchange, setExchange] = useState<Exchange>(editing?.exchange ?? 'NSE');
  const [status, setStatus] = useState<HoldingStatus>(editing?.status ?? 'WATCHLIST');
  const [website, setWebsite] = useState(editing?.website ?? '');
  const [aliases, setAliases] = useState(editing?.aliases.join(', ') ?? '');
  const [keywords, setKeywords] = useState(editing?.industryKeywords.join(', ') ?? '');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const err = validateCompany({ name, symbol, exchange }, existing, editing?.id);
    if (err) {
      setError(err);
      return;
    }
    const base = companyFromForm({ name, symbol, exchange, status, aliases, industryKeywords: keywords, website });
    onSave(
      editing
        ? { ...editing, ...base, thesis: editing.thesis, horizon: editing.horizon, notes: editing.notes, transactions: editing.transactions }
        : base,
      editing?.id
    );
    onClose();
  }

  return (
    <Modal title={editing ? `Edit ${editing.symbol}` : 'Add company'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div>
          <label className="label" htmlFor="co-name">
            Company name
          </label>
          <input id="co-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bank of Maharashtra" autoFocus />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="label" htmlFor="co-symbol">
              Symbol
            </label>
            <input id="co-symbol" className="input uppercase" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="MAHABANK" />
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
          <label className="label" htmlFor="co-status">
            Status
          </label>
          <select id="co-status" className="input" value={status} onChange={(e) => setStatus(e.target.value as HoldingStatus)}>
            <option value="WATCHLIST">Watchlist</option>
            <option value="OWNED">Owned</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="co-web">
            Website (only used to show the logo, optional)
          </label>
          <input id="co-web" className="input" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="e.g. olaelectric.com" inputMode="url" autoCapitalize="none" />
        </div>
        <div>
          <label className="label" htmlFor="co-alias">
            Other names used in news (comma-separated, optional)
          </label>
          <input id="co-alias" className="input" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="e.g. BoM, Maha Bank" />
        </div>
        <div>
          <label className="label" htmlFor="co-kw">
            Sector keywords for industry news (comma-separated, optional)
          </label>
          <input id="co-kw" className="input" value={keywords} onChange={(e) => setKeywords(e.target.value)} placeholder="e.g. psu banks, repo rate" />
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
            {editing ? 'Save changes' : 'Add company'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface TxFormProps {
  initial?: { date: string; quantity: number; price: number };
  onSave: (v: { date: string; quantity: number; price: number }) => void;
  onClose: () => void;
}

export function TransactionFormModal({ initial, onSave, onClose }: TxFormProps) {
  const [date, setDate] = useState(initial?.date ?? '');
  const [quantity, setQuantity] = useState(initial ? String(initial.quantity) : '');
  const [price, setPrice] = useState(initial ? String(initial.price) : '');
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const r = validateTransaction({ date, quantity, price });
    if (!r.ok) {
      setError(r.error);
      return;
    }
    onSave(r.value);
    onClose();
  }

  return (
    <Modal title={initial ? 'Edit purchase' : 'Add purchase'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="tx-qty">
              Quantity (shares)
            </label>
            <input id="tx-qty" className="input" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="50" autoFocus />
          </div>
          <div>
            <label className="label" htmlFor="tx-price">
              Price per share (INR)
            </label>
            <input id="tx-price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="93.83" />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="tx-date">
            Purchase date (optional)
          </label>
          <input id="tx-date" type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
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
            Save purchase
          </button>
        </div>
      </form>
    </Modal>
  );
}
