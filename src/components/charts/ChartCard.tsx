import { useId, useState } from 'react';
import type { ReactNode } from 'react';

export interface ChartTable {
  columns: string[];
  rows: Array<Array<string | number>>;
}

/**
 * Card around a chart: title, one-line takeaway, optional controls row, and a
 * "View as table" switch so every value is reachable without hover or colour.
 */
export function ChartCard({ title, subtitle, controls, table, children, footer }: { title: string; subtitle?: ReactNode; controls?: ReactNode; table?: ChartTable; children: ReactNode; footer?: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  const id = useId();
  return (
    <section className="card" aria-labelledby={id}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          {subtitle && <p className="muted mt-0.5">{subtitle}</p>}
        </div>
        {table && (
          <button type="button" className="btn btn-ghost btn-sm" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'View chart' : 'View as table'}
          </button>
        )}
      </div>
      {controls && <div className="mt-3">{controls}</div>}
      <div className="mt-3">
        {asTable && table ? (
          <div className="max-h-72 overflow-auto rounded-lg border border-rule dark:border-line-dark">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-paper text-left dark:bg-card-dark">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c} scope="col" className="border-b border-rule px-3 py-2 font-semibold dark:border-line-dark">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className="odd:bg-black/[0.02] dark:odd:bg-white/[0.03]">
                    {r.map((cell, j) => (
                      <td key={j} className="px-3 py-1.5 tabular-nums">
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
      {footer && <div className="mt-3">{footer}</div>}
    </section>
  );
}

/** Segmented single-choice control (a filter row above a chart). */
export function SegTabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<[T, string]>; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border border-rule bg-paper p-0.5 dark:border-line-dark dark:bg-card-dark">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={value === v}
          onClick={() => onChange(v)}
          className={`min-h-10 whitespace-nowrap rounded-md px-3.5 text-sm font-medium ${value === v ? 'bg-navy-700 text-white dark:bg-navy-500' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
