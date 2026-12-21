import { useMemo, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { Company } from '../../types';
import {
  allocation,
  clipTimeline,
  formatInrCompact,
  formatInrWhole,
  milestoneProgress,
  niceScale,
  RANGE_LABEL,
} from '../../services/networth';
import type { AllocationBy, MonthBucket, RangeKey, TimelinePoint } from '../../services/networth';
import { Check } from '../icons';
import { ChartCard, SegTabs } from './ChartCard';
import { useChartColors } from './theme';

const fmtDate = (t: number) => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** Tooltip shell: value leads (strong), label follows; rows are keyed with a short line, not a box. */
function TipBox({ title, rows }: { title: string; rows: Array<{ name: string; value: string; color: string }> }) {
  const c = useChartColors();
  return (
    <div className="rounded-lg border px-3 py-2 text-sm shadow-md" style={{ background: c.surface, borderColor: c.axis, color: c.text }}>
      <div className="mb-1 text-xs" style={{ color: c.textSecondary }}>
        {title}
      </div>
      {rows.map((r) => (
        <div key={r.name} className="flex items-center gap-2">
          <span aria-hidden="true" className="inline-block h-0.5 w-3 shrink-0 rounded" style={{ background: r.color }} />
          <strong className="tabular-nums">{r.value}</strong>
          <span style={{ color: c.textSecondary }}>{r.name}</span>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 1. Money invested over time
// ---------------------------------------------------------------------------

export function InvestedChart({ points, now, undated }: { points: TimelinePoint[]; now: number; undated: number }) {
  const c = useChartColors();
  const [range, setRange] = useState<RangeKey>('ALL');
  const data = useMemo(() => clipTimeline(points, range, now), [points, range, now]);
  const last = data[data.length - 1];
  const first = data[0];
  const yScale = useMemo(() => niceScale(Math.max(...data.map((p) => p.invested), 0)), [data]);
  const spanDays = first && last ? (last.t - first.t) / 86400000 : 0;
  const tick = (t: number) =>
    new Date(t).toLocaleDateString('en-IN', spanDays > 400 ? { month: 'short', year: '2-digit' } : spanDays > 60 ? { month: 'short' } : { day: 'numeric', month: 'short' });
  const added = last && first ? last.invested - first.invested : 0;

  return (
    <ChartCard
      title="Your money, growing"
      subtitle={range === 'ALL' || !first ? 'Total invested since your first purchase.' : `Added ${formatInrWhole(added)} in the last ${RANGE_LABEL[range].toLowerCase()}.`}
      controls={<SegTabs label="Time range" value={range} onChange={setRange} options={[['6M', '6 months'], ['1Y', '1 year'], ['ALL', 'All time']]} />}
      table={{ columns: ['Date', 'Total invested'], rows: data.map((p) => [fmtDate(p.t), formatInrWhole(p.invested)]) }}
      footer={
        undated ? (
          <p className="muted text-xs">
            {undated} purchase{undated === 1 ? ' has' : 's have'} no date, so {undated === 1 ? 'it is' : 'they are'} counted on the day of your first dated purchase. Add dates for a truer picture.
          </p>
        ) : undefined
      }
    >
      <div className="h-60 w-full sm:h-72" role="img" aria-label={`Area chart of total invested over time, ending at ${formatInrWhole(last?.invested ?? 0)}.`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 28, right: 20, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fill: c.textSecondary, fontSize: 12 }} axisLine={{ stroke: c.axis }} tickLine={false} minTickGap={36} tickMargin={6} />
            <YAxis width={54} domain={[0, yScale.max]} ticks={yScale.ticks} tickFormatter={formatInrCompact} tick={{ fill: c.textSecondary, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ stroke: c.axis, strokeWidth: 1 }}
              content={(p) => {
                const row = p.payload?.[0]?.payload as TimelinePoint | undefined;
                return p.active && row ? <TipBox title={fmtDate(row.t)} rows={[{ name: 'Total invested', value: formatInrWhole(row.invested), color: c.series1 }]} /> : null;
              }}
            />
            <Area type="stepAfter" dataKey="invested" stroke={c.series1} strokeWidth={2} fill={c.series1} fillOpacity={0.1} dot={false} activeDot={{ r: 5, fill: c.series1, stroke: c.surface, strokeWidth: 2 }} isAnimationActive={false} />
            {last && (
              <ReferenceDot x={last.t} y={last.invested} r={4} fill={c.series1} stroke={c.surface} strokeWidth={2} ifOverflow="visible" label={{ value: formatInrCompact(last.invested), position: 'top', fill: c.text, fontSize: 12, fontWeight: 600 }} />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------
// 2. Month by month
// ---------------------------------------------------------------------------

export function MonthlyChart({ months }: { months: MonthBucket[] }) {
  const c = useChartColors();
  const firstIdx = months.findIndex((m) => m.amount > 0);
  const active = firstIdx === -1 ? [] : months.slice(firstIdx);
  const avg = active.length ? active.reduce((s, m) => s + m.amount, 0) / active.length : 0;
  const yScale = useMemo(() => niceScale(Math.max(...months.map((m) => m.amount), avg)), [months, avg]);
  const best = months.reduce((b, m) => (m.amount > b.amount ? m : b), months[0] as MonthBucket);
  const investedMonths = months.filter((m) => m.amount > 0).length;

  return (
    <ChartCard
      title="Month by month"
      subtitle={
        investedMonths
          ? `You invested in ${investedMonths} of the last ${months.length} months. Your best month: ${best.label} (${formatInrWhole(best.amount)}).`
          : 'Add dated purchases to see your monthly rhythm.'
      }
      table={{ columns: ['Month', 'Purchases', 'Invested'], rows: months.map((m) => [m.label, m.count, formatInrWhole(m.amount)]) }}
    >
      <div className="h-56 w-full sm:h-64" role="img" aria-label="Column chart of the amount invested in each of the last twelve months.">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={months} margin={{ top: 12, right: 12, bottom: 0, left: 0 }} accessibilityLayer>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" tickFormatter={(l: string) => l.split(' ')[0] ?? l} tick={{ fill: c.textSecondary, fontSize: 12 }} axisLine={{ stroke: c.axis }} tickLine={false} interval="preserveStartEnd" minTickGap={4} tickMargin={6} />
            <YAxis width={54} domain={[0, yScale.max]} ticks={yScale.ticks} tickFormatter={formatInrCompact} tick={{ fill: c.textSecondary, fontSize: 12 }} axisLine={false} tickLine={false} />
            <Tooltip
              cursor={{ fill: c.grid, fillOpacity: 0.6 }}
              content={(p) => {
                const row = p.payload?.[0]?.payload as MonthBucket | undefined;
                return p.active && row ? (
                  <TipBox title={`${row.label}${row.count ? ` · ${row.count} purchase${row.count === 1 ? '' : 's'}` : ''}`} rows={[{ name: 'Invested', value: formatInrWhole(row.amount), color: c.series1 }]} />
                ) : null;
              }}
            />
            {avg > 0 && active.length > 1 && (
              <ReferenceLine y={avg} stroke={c.textSecondary} strokeWidth={1.5} strokeDasharray="6 4" ifOverflow="extendDomain" />
            )}
            <Bar dataKey="amount" fill={c.series1} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} activeBar={{ fill: c.series1, fillOpacity: 0.75 }} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {avg > 0 && active.length > 1 && (
        <p className="mt-2 flex items-center gap-2 text-xs" style={{ color: c.textSecondary }}>
          <svg width="22" height="4" aria-hidden="true">
            <line x1="0" y1="2" x2="22" y2="2" stroke={c.textSecondary} strokeWidth="1.5" strokeDasharray="6 4" />
          </svg>
          Average <strong style={{ color: c.text }}>{formatInrWhole(avg)}</strong> a month since you started
        </p>
      )}
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------
// 3. Where it is invested: donut for the shape, ranked list for the numbers
// ---------------------------------------------------------------------------

const MAX_SLICES = 5; // 5 named slices + "Others" keeps every colour distinguishable

export function AllocationDonut({ companies, valueOf, basis }: { companies: Company[]; valueOf?: (c: Company) => number; basis: 'current value' | 'amount invested' }) {
  const c = useChartColors();
  const [by, setBy] = useState<AllocationBy>('company');
  const [active, setActive] = useState<number | null>(null);
  const slices = useMemo(() => allocation(companies, by, valueOf), [companies, by, valueOf]);
  const total = slices.reduce((s, x) => s + x.amount, 0);

  const rows = useMemo(() => {
    const head = slices.slice(0, MAX_SLICES);
    const rest = slices.slice(MAX_SLICES);
    const out = head.map((s, i) => ({ ...s, color: c.slices[i] as string }));
    if (rest.length) out.push({ key: '__others', label: `Others (${rest.length})`, amount: rest.reduce((s, x) => s + x.amount, 0), share: rest.reduce((s, x) => s + x.share, 0), color: c.other });
    return out;
  }, [slices, c.slices, c.other]);

  const top = slices[0];
  const pct = (s: number) => `${s >= 0.1 ? Math.round(s * 100) : Math.round(s * 1000) / 10}%`;
  const focus = active !== null ? rows[active] : null;
  const toggle = (i: number) => setActive((cur) => (cur === i ? null : i));

  return (
    <ChartCard
      title="Where your money works"
      subtitle={top ? `${top.label} is your largest ${by === 'company' ? 'holding' : 'sector'} at ${pct(top.share)} of your ${basis}.` : undefined}
      controls={
        <SegTabs
          label="Group by"
          value={by}
          onChange={(v) => {
            setBy(v);
            setActive(null);
          }}
          options={[['company', 'By company'], ['sector', 'By sector']]}
        />
      }
      table={{ columns: [by === 'company' ? 'Company' : 'Sector', basis === 'current value' ? 'Current value' : 'Invested', 'Share'], rows: slices.map((s) => [s.label, formatInrWhole(s.amount), pct(s.share)]) }}
    >
      <div className="grid items-center gap-4 sm:grid-cols-[13rem_1fr]">
        <div className="relative mx-auto h-52 w-52" role="img" aria-label={`Donut chart of your ${basis} by ${by}. ${rows.map((r) => `${r.label} ${pct(r.share)}`).join(', ')}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={rows}
                dataKey="amount"
                nameKey="label"
                innerRadius="62%"
                outerRadius="100%"
                startAngle={90}
                endAngle={-270}
                stroke={c.surface}
                strokeWidth={2}
                isAnimationActive={false}
                onMouseEnter={(_, i) => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onClick={(_, i) => toggle(i)}
              >
                {rows.map((r, i) => (
                  <Cell key={r.key} fill={r.color} fillOpacity={active === null || active === i ? 1 : 0.35} style={{ cursor: 'pointer', outline: 'none' }} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center" aria-live="polite">
            <span className="line-clamp-2 text-xs" style={{ color: c.textSecondary }}>
              {focus ? focus.label : 'Total'}
            </span>
            <span className="text-lg font-bold leading-tight tabular-nums" style={{ color: c.text }}>
              {focus ? pct(focus.share) : formatInrCompact(total)}
            </span>
            {focus && (
              <span className="text-xs tabular-nums" style={{ color: c.textSecondary }}>
                {formatInrCompact(focus.amount)}
              </span>
            )}
          </div>
        </div>

        <ul className="space-y-1" aria-label="Breakdown">
          {rows.map((r, i) => (
            <li key={r.key}>
              <button
                type="button"
                className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-black/5 dark:hover:bg-white/5 ${active === i ? 'bg-black/5 dark:bg-white/10' : ''}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => toggle(i)}
                aria-pressed={active === i}
                title={`${r.label}: ${formatInrWhole(r.amount)} (${pct(r.share)})`}
              >
                <span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-sm" style={{ background: r.color }} />
                <span className="min-w-0 flex-1 truncate font-medium">{r.label}</span>
                <span className="shrink-0 tabular-nums">
                  <strong>{pct(r.share)}</strong> <span className="muted">&middot; {formatInrCompact(r.amount)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  );
}

// ---------------------------------------------------------------------------
// 4. Milestones
// ---------------------------------------------------------------------------

export function MilestoneCard({ total }: { total: number }) {
  const c = useChartColors();
  const m = milestoneProgress(total);
  const pct = Math.round(m.fraction * 100);
  return (
    <section className="card" aria-label="Milestones">
      <h2 className="text-base font-semibold">Milestones</h2>
      {m.next ? (
        <>
          <p className="mt-1 text-sm">
            <strong>{formatInrWhole(m.remaining)}</strong> to your next milestone, <strong>{formatInrCompact(m.next)}</strong>. You are {pct}% of the way there.
          </p>
          <div className="mt-3 h-3 w-full overflow-hidden rounded-full" style={{ background: c.track }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Progress from ${formatInrCompact(m.previous)} to ${formatInrCompact(m.next)}`}>
            <div className="h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${Math.max(2, pct)}%`, background: c.series1 }} />
          </div>
          <div className="mt-1 flex justify-between text-xs tabular-nums" style={{ color: c.textSecondary }}>
            <span>{formatInrCompact(m.previous)}</span>
            <span>{formatInrCompact(m.next)}</span>
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm">You have cleared every milestone on our ladder. That is a remarkable journey.</p>
      )}
      {m.reached.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Milestones reached">
          {m.reached.map((r) => (
            <li key={r} className="chip inline-flex items-center gap-1 bg-navy-50 text-navy-800 dark:bg-white/10 dark:text-navy-100">
              <Check size={12} /> {formatInrCompact(r)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
