import { useEffect, useState } from 'react';

interface IndexQuote {
  name: string;
  value: number;
  change: number;
  changePct: number;
}

const fmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** Scrolling strip of index levels read from data/indices.json (delayed, context only). */
export function IndicesTicker() {
  const [items, setItems] = useState<IndexQuote[]>([]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        if (import.meta.env.DEV) await fetch(`${import.meta.env.BASE_URL}__refresh-indices`).catch(() => undefined);
        const res = await fetch(`${import.meta.env.BASE_URL}data/indices.json?t=${Date.now()}`);
        if (!res.ok) return;
        const j = (await res.json()) as { items?: IndexQuote[] };
        if (alive && j.items?.length) setItems(j.items);
      } catch {
        /* ticker is optional */
      }
    };
    void load();
    const t = setInterval(load, 5 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (!items.length) return null;
  const row = items.map((i) => {
    const up = i.change >= 0;
    return (
      <span key={i.name} className="mr-4 inline-flex shrink-0 items-baseline gap-2 whitespace-nowrap text-xs">
        <span className="font-semibold">{i.name}</span>
        <span className="tabular-nums">{fmt.format(i.value)}</span>
        <span className={`tabular-nums ${up ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
          {up ? '▲' : '▼'} {fmt.format(Math.abs(i.change))} ({up ? '+' : '-'}{Math.abs(i.changePct).toFixed(2)}%)
        </span>
      </span>
    );
  });

  return (
    <div className="flex flex-nowrap items-center gap-x-2 overflow-x-auto whitespace-nowrap border-b border-rule bg-paper px-3 py-1.5 [scrollbar-width:none] dark:border-line-dark dark:bg-card-dark [&::-webkit-scrollbar]:hidden" role="region" aria-label="Market indices (delayed)">
      {row}
    </div>
  );
}
