import { useMemo, useRef, useState } from 'react';
import type { Company } from '../types';
import { FIELD_LABEL, buildRows, parseTable, planImport, suggestMapping } from '../services/importCsv';
import type { Field, ImportMode, ImportPlan, Mapping, ParsedTable } from '../services/importCsv';
import { formatInr } from '../utils/format';
import { Modal } from './Modal';

interface Props {
  existing: readonly Company[];
  onImport: (plan: ImportPlan) => void;
  onClose: () => void;
}

const MAX_BYTES = 2 * 1024 * 1024;
const FIELDS: Field[] = ['symbol', 'name', 'quantity', 'price', 'date', 'side'];
const OPTIONAL: Field[] = ['name', 'date', 'side'];

/**
 * Import purchases from a broker CSV. The file is read and checked in this browser; nothing is uploaded. The
 * user sees what was understood, row by row, and chooses what to import before anything changes.
 */
export function ImportModal({ existing, onImport, onClose }: Props) {
  const [text, setText] = useState('');
  const [table, setTable] = useState<ParsedTable | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [off, setOff] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<ImportMode>('add');
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function load(raw: string) {
    const t = parseTable(raw);
    if ('error' in t) {
      setError(t.error);
      return;
    }
    setError(null);
    setTable(t);
    setMapping(suggestMapping(t.headers));
    setOff(new Set());
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError('That file is too large to be a broker export (over 2 MB).');
      return;
    }
    const raw = await file.text();
    setText(raw);
    load(raw);
    if (fileRef.current) fileRef.current.value = '';
  }

  const rows = useMemo(() => (table ? buildRows(table, mapping, existing) : []), [table, mapping, existing]);
  const usable = rows.map((r, i) => (r.errors.length === 0 ? i : -1)).filter((i) => i >= 0);
  const chosen = useMemo(() => rows.filter((r, i) => r.errors.length === 0 && !off.has(i)), [rows, off]);
  const plan = useMemo(() => planImport(chosen, existing, mode), [chosen, existing, mode]);
  const needed = mapping.quantity === undefined || mapping.price === undefined || (mapping.symbol === undefined && mapping.name === undefined);

  function toggle(i: number) {
    setOff((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function confirm() {
    onImport(plan);
    onClose();
  }

  return (
    <Modal title="Import from a broker CSV" onClose={onClose}>
      {!table ? (
        <div className="space-y-3">
          <p className="text-sm">
            Export your holdings or your trades from your broker as a CSV file and choose it here. It is read in this browser and is never uploaded. You will see what was understood before anything is added.
          </p>
          <div>
            <label className="label" htmlFor="import-file">
              CSV file
            </label>
            <input id="import-file" ref={fileRef} type="file" accept=".csv,.txt,text/csv,text/plain" className="input" onChange={(e) => void onFile(e.target.files?.[0])} data-testid="import-file" />
          </div>
          <div>
            <label className="label" htmlFor="import-paste">
              Or paste the rows
            </label>
            <textarea id="import-paste" className="input min-h-28 font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} placeholder={'Symbol, Quantity, Average price\nSYMBOL, 10, 100.50'} data-testid="import-paste" />
          </div>
          <p className="muted text-xs">
            Works with files that have a header row with columns like symbol or company name, quantity and average price. A trades file with a date and buy or sell column imports each trade, sales included.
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
            <button type="button" className="btn btn-primary" onClick={() => load(text)} disabled={!text.trim()} data-testid="import-read">
              Review
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-sm">
            Check that each column was understood, then review the rows. Rows that cannot be imported are marked and left out.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {FIELDS.map((f) => (
              <div key={f} className="min-w-0">
                <label className="label" htmlFor={`map-${f}`}>
                  {FIELD_LABEL[f]}
                  {OPTIONAL.includes(f) ? ' (optional)' : ''}
                </label>
                <select
                  id={`map-${f}`}
                  className="input"
                  value={mapping[f] ?? ''}
                  onChange={(e) => setMapping((m) => ({ ...m, [f]: e.target.value === '' ? undefined : Number(e.target.value) }))}
                  data-testid={`map-${f}`}
                >
                  <option value="">Not in the file</option>
                  {table.headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          {needed ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              Choose a column for quantity, price and the company (symbol or name) to continue.
            </p>
          ) : (
            <>
              <p className="text-sm" data-testid="import-summary">
                {rows.length} {rows.length === 1 ? 'row' : 'rows'} in the file: <strong>{usable.length}</strong> can be imported
                {rows.length - usable.length > 0 && <>, {rows.length - usable.length} cannot</>}. Selected: <strong>{chosen.length}</strong>.
              </p>
              <ul className="max-h-64 divide-y divide-rule overflow-y-auto rounded-lg border border-rule dark:divide-line-dark dark:border-line-dark" aria-label="Rows in the file">
                {rows.slice(0, 300).map((r, i) => (
                  <li key={i} className="flex min-w-0 items-start gap-2 px-3 py-2 text-sm" data-testid={`import-row-${i}`}>
                    <input type="checkbox" className="mt-1 shrink-0" checked={r.errors.length === 0 && !off.has(i)} disabled={r.errors.length > 0} onChange={() => toggle(i)} aria-label={`Import line ${r.line}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {r.match ? `${r.match.name} (${r.match.symbol})` : 'Unrecognised company'}
                      </div>
                      <div className="muted text-xs">
                        {r.side === 'SELL' ? 'Sold' : 'Bought'} {r.quantity} &times; {formatInr(r.price)}
                        {r.date ? ` · ${r.date}` : ' · no date'} · line {r.line}
                      </div>
                      {r.errors.map((e) => (
                        <div key={e} className="text-xs text-red-600 dark:text-red-400">
                          {e}
                        </div>
                      ))}
                      {r.warnings.map((w) => (
                        <div key={w} className="text-xs text-amber-700 dark:text-amber-300">
                          {w}
                        </div>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              {rows.length > 300 && <p className="muted text-xs">Showing the first 300 rows; all selected rows are imported.</p>}
              <fieldset className="space-y-1">
                <legend className="label">If you already have records for these companies</legend>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="import-mode" className="mt-1" checked={mode === 'add'} onChange={() => setMode('add')} data-testid="mode-add" />
                  <span>Add the new records. Exact duplicates (same date, quantity and price) are skipped.</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input type="radio" name="import-mode" className="mt-1" checked={mode === 'replace'} onChange={() => setMode('replace')} data-testid="mode-replace" />
                  <span>Replace what I have for the companies in this file (use this for a fresh holdings export).</span>
                </label>
              </fieldset>
              <p className="text-sm" data-testid="import-plan">
                This will add <strong>{plan.added}</strong> {plan.added === 1 ? 'record' : 'records'} across <strong>{plan.companies.length}</strong> {plan.companies.length === 1 ? 'company' : 'companies'}
                {plan.newCompanies > 0 && <> ({plan.newCompanies} new)</>}
                {plan.duplicates > 0 && <>, skip {plan.duplicates} already recorded</>}
                {plan.replaced > 0 && <>, and remove {plan.replaced} existing {plan.replaced === 1 ? 'record' : 'records'} it replaces</>}
                {plan.skipped.length > 0 && <>, and leave out {plan.skipped.length} {plan.skipped.length === 1 ? 'sale' : 'sales'} larger than the shares held</>}.
              </p>
            </>
          )}
          <div className="flex justify-between gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => setTable(null)}>
              Back
            </button>
            <div className="flex gap-2">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={confirm} disabled={needed || plan.companies.length === 0} data-testid="import-confirm">
                Import
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
