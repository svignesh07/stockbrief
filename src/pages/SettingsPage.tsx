import { useRef, useState } from 'react';
import type { SourceStatus } from '../types';
import { useApp } from '../hooks/useApp';
import { ConfirmModal } from '../components/Modal';
import { Download, Info, ShieldCheck, Upload } from '../components/icons';
import { exportJson, parseImport } from '../services/store';
import { SNAPSHOT_REFRESH_HOURS, SOURCES } from '../news/sources';
import { isSourceEnabled } from '../news/collector';
import { PUBLISHERS } from '../news/publishers';
import { formatDateTime } from '../utils/format';
import type { AppState } from '../types';

const STATE_STYLE: Record<SourceStatus['state'], string> = {
  ok: 'bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-200',
  failed: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-200',
  skipped: 'bg-slate-200 text-slate-700 dark:bg-slate-700/60 dark:text-slate-200',
  unsupported: 'bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200',
};

export function SettingsPage() {
  const { state, dispatch, cache, resetAll, refresh, loading, persistOk, hiddenByPublisher } = useApp();
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [pendingImport, setPendingImport] = useState<AppState | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  function doExport() {
    const blob = new Blob([exportJson(state)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockbrief-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage({ tone: 'ok', text: 'Backup downloaded. It contains your portfolio, thesis, notes and saved stories - keep it private.' });
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setMessage({ tone: 'error', text: 'That file is too large to be a StockBrief backup.' });
      return;
    }
    const r = parseImport(await file.text());
    if (!r.ok) setMessage({ tone: 'error', text: r.error });
    else setPendingImport(r.state);
    if (fileRef.current) fileRef.current.value = '';
  }

  const statusOf = (id: string) => cache.statuses.find((s) => s.sourceId === id);

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Settings</h1>

      {message && (
        <div role="status" data-testid="settings-message" className={`rounded-xl border px-3 py-2 text-sm ${message.tone === 'ok' ? 'border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/40 dark:text-green-100' : 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'}`}>
          {message.text}
        </div>
      )}

      <section className="card" aria-label="Appearance">
        <h2 className="mb-2 font-semibold">Appearance</h2>
        <p className="muted mb-3">Light and dark mode are in the menu (top left).</p>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={state.prefs.showLogos} onChange={(e) => dispatch({ type: 'prefs/set', patch: { showLogos: e.target.checked } })} data-testid="logos-toggle" />
          <span>
            <strong>Show company logos</strong> - your browser asks each company&apos;s own website for its icon and, if that fails, Google&apos;s favicon service (which sees only the company domain). Nothing about your portfolio is sent. Turn off to show initials only.
          </span>
        </label>
        <label className="mt-3 flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={state.prefs.demoMode} onChange={(e) => dispatch({ type: 'prefs/set', patch: { demoMode: e.target.checked } })} data-testid="demo-toggle" />
          <span>
            <strong>Demo mode</strong> - add clearly labelled, fictional example stories (cyber incident, earnings, EV registrations, fundraising, telecom debt) so you can see how the app works. They are never mixed in
            unlabelled and are not real news.
          </span>
        </label>
      </section>

      <section className="card" aria-label="Your data">
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <ShieldCheck size={18} /> Your data &amp; privacy
        </h2>
        <p className="muted">
          Your portfolio, thesis, notes, saved stories and preferences are stored only in this browser&apos;s localStorage. StockBrief has no server and no account; nothing about your portfolio is uploaded anywhere. The only network
          requests it makes are downloads of public news data. Clearing site data or switching browser removes your information, so export a backup occasionally.
          {!persistOk && ' Local storage is currently unavailable in this browser.'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn btn-ghost" onClick={doExport} data-testid="export">
            <Download size={16} /> Export JSON
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
            <Upload size={16} /> Import JSON
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" data-testid="import-file" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button type="button" className="btn btn-danger" onClick={() => setConfirmReset(true)} data-testid="reset">
            Reset all data
          </button>
        </div>
      </section>

      <section className="card" aria-label="Publishers">
        <h2 className="font-semibold">Publishers</h2>
        <p className="muted mt-1">The same story is often carried by dozens of outlets. Keep only the publishers you trust and the rest are hidden (never deleted, so you can switch back any time). Official sources such as RBI are always shown.</p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={state.prefs.publisherFilter} onChange={(e) => dispatch({ type: 'prefs/set', patch: { publisherFilter: e.target.checked } })} data-testid="publisher-filter" />
          Only show stories from the publishers below
        </label>
        <ul className="mt-2 grid gap-1.5 sm:grid-cols-2" aria-label="Chosen publishers">
          {PUBLISHERS.map((p) => {
            const on = state.prefs.publishers.includes(p.id);
            return (
              <li key={p.id}>
                <label className={`flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm dark:border-line-dark ${state.prefs.publisherFilter ? '' : 'opacity-50'}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={!state.prefs.publisherFilter}
                    onChange={(e) => dispatch({ type: 'prefs/set', patch: { publishers: e.target.checked ? [...state.prefs.publishers, p.id] : state.prefs.publishers.filter((x) => x !== p.id) } })}
                  />
                  {p.name}
                </label>
              </li>
            );
          })}
        </ul>
        {state.prefs.publisherFilter && (
          <p className="muted mt-2" data-testid="publisher-hidden">
            {hiddenByPublisher} collected {hiddenByPublisher === 1 ? 'story is' : 'stories are'} hidden because of this filter.
          </p>
        )}
      </section>

      <section className="card" aria-label="News sources">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">News sources</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void refresh(true)} disabled={loading}>
            Re-check now
          </button>
        </div>
        <p className="muted mt-1">
          Last attempt: {formatDateTime(cache.lastAttemptAt)} &middot; last success: {formatDateTime(cache.lastSuccessAt)} &middot; snapshot generated: {formatDateTime(cache.dataAsOf)}
        </p>
        <p className="muted mt-1">The news snapshot is rebuilt automatically every {SNAPSHOT_REFRESH_HOURS} hours; re-checking only loads the latest copy.</p>
        <ul className="mt-3 space-y-3">
          {SOURCES.map((s) => {
            const st = statusOf(s.id);
            const enabled = isSourceEnabled(s, state.prefs);
            return (
              <li key={s.id} className="rounded-xl border border-slate-200 p-3 dark:border-line-dark" data-testid={`source-${s.id}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  <span className="chip bg-black/5 capitalize text-slate-600 dark:bg-white/10 dark:text-slate-300">{s.type}</span>
                  {st && <span className={`chip capitalize ${STATE_STYLE[st.state]}`}>{st.state}</span>}
                  {st && st.state === 'ok' && <span className="text-xs text-slate-500">{st.itemCount} items</span>}
                  {s.kind !== 'unsupported' && (
                    <label className="ml-auto flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={enabled} onChange={(e) => dispatch({ type: 'prefs/set', patch: { sources: { ...state.prefs.sources, [s.id]: e.target.checked } } })} />
                      {s.kind === 'snapshot' || s.kind === 'shards' ? 'Use' : 'Try direct fetch'}
                    </label>
                  )}
                </div>
                <p className="muted mt-1">{s.description}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  <strong>Limitation:</strong> {s.limitation}
                </p>
                {st?.message && st.state !== 'unsupported' && <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">Status: {st.message}</p>}
              </li>
            );
          })}
        </ul>
        <div className="mt-4">
          <label className="label" htmlFor="cors-proxy">
            Optional: your own CORS proxy for direct fetches
          </label>
          <input
            id="cors-proxy"
            className="input"
            placeholder="https://your-worker.example.workers.dev/?url=  (leave empty for none)"
            value={state.prefs.corsProxy}
            onChange={(e) => dispatch({ type: 'prefs/set', patch: { corsProxy: e.target.value.trim() } })}
          />
          <p className="muted mt-1">
            Empty by default - no third-party proxy is ever used unless you add one. Feed URLs are appended URL-encoded (or substituted for <code>{'{url}'}</code>). Anything you route through a proxy passes through its operator.
          </p>
        </div>
      </section>

      <section className="card" aria-label="About">
        <h2 className="mb-1 flex items-center gap-2 font-semibold">
          <Info size={18} /> About StockBrief
        </h2>
        <ul className="muted list-disc space-y-1 pl-5">
          <li>It is an information tool, not investment advice, and never produces buy or sell instructions.</li>
          <li>Priority, sentiment and category come from transparent keyword rules, not AI. They can be wrong - always read the original source.</li>
          <li>The "Why it matters" text is generic by event type. It is a prompt for your own thinking.</li>
          <li>Verified facts are only taken from official sources; everything else is shown as a media-reported claim.</li>
          <li>The app works offline using the last news it collected. It cannot fetch news in the background while closed, and has no push notifications or email.</li>
          <li>It installs to your Android home screen from the browser menu (&quot;Install app&quot; / &quot;Add to Home screen&quot;).</li>
        </ul>
      </section>

      {pendingImport && (
        <ConfirmModal
          title="Replace your data with this backup?"
          message={`This will replace your current ${state.companies.length} companies and notes with ${pendingImport.companies.length} companies from the file. Export first if you want to keep the current data.`}
          confirmLabel="Replace my data"
          onConfirm={() => {
            dispatch({ type: 'data/replace', state: pendingImport });
            setMessage({ tone: 'ok', text: `Imported ${pendingImport.companies.length} companies.` });
          }}
          onClose={() => setPendingImport(null)}
        />
      )}
      {confirmReset && (
        <ConfirmModal
          title="Reset all StockBrief data?"
          message="This erases your portfolio, notes, saved stories, preferences and the cached news from this browser and restores the default watchlist."
          confirmLabel="Reset everything"
          onConfirm={() => {
            resetAll();
            setMessage({ tone: 'ok', text: 'All data was reset.' });
          }}
          onClose={() => setConfirmReset(false)}
        />
      )}
    </div>
  );
}
