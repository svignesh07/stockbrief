import { useApp } from '../hooks/useApp';
import { formatDateTime, timeAgo } from '../utils/format';
import { FlaskConical, TriangleAlert, WifiOff } from './icons';

/** Honest data-state messages: offline, stale, missing, demo, storage problems. */
export function StatusBanner() {
  const { online, freshness, cache, now, state, persistOk, dispatch } = useApp();
  const banners: Array<{ key: string; tone: 'amber' | 'purple' | 'red'; icon: 'wifi' | 'warn' | 'flask'; text: string; action?: { label: string; run: () => void } }> = [];

  if (!persistOk) {
    banners.push({
      key: 'storage',
      tone: 'red',
      icon: 'warn',
      text: 'Your browser is blocking local storage (private mode?). Changes to your portfolio will be lost when you close this tab. Use Settings > Export to keep a copy.',
    });
  }
  if (!online) {
    banners.push({
      key: 'offline',
      tone: 'amber',
      icon: 'wifi',
      text: `You are offline. Showing news last collected ${cache.lastSuccessAt ? timeAgo(cache.lastSuccessAt, now) : 'never'}.`,
    });
  }
  if (freshness === 'stale') {
    banners.push({
      key: 'stale',
      tone: 'amber',
      icon: 'warn',
      text: `News may be out of date: the newest data was generated ${formatDateTime(cache.dataAsOf ?? cache.lastSuccessAt)}. The scheduled snapshot may not be running - see Settings > News sources.`,
    });
  }
  if (state.prefs.demoMode) {
    banners.push({
      key: 'demo',
      tone: 'purple',
      icon: 'flask',
      text: 'DEMO MODE: stories marked DEMO are fictional illustrations, not real events. Other stories are live and unlabelled as demo.',
      action: { label: 'Turn off', run: () => dispatch({ type: 'prefs/set', patch: { demoMode: false } }) },
    });
  }
  if (!banners.length) return null;

  const tones = {
    amber: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100',
    purple: 'border-purple-300 bg-purple-50 text-purple-900 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-100',
    red: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100',
  };

  return (
    <div className="space-y-2" role="status">
      {banners.map((b) => (
        <div key={b.key} data-testid={`banner-${b.key}`} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm ${tones[b.tone]}`}>
          <span className="mt-0.5 shrink-0">{b.icon === 'wifi' ? <WifiOff size={16} /> : b.icon === 'flask' ? <FlaskConical size={16} /> : <TriangleAlert size={16} />}</span>
          <span className="flex-1">{b.text}</span>
          {b.action && (
            <button type="button" className="btn btn-ghost btn-sm shrink-0" onClick={b.action.run}>
              {b.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
