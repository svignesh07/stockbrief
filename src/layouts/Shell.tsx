import type { ReactNode } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import type { Route } from '../hooks/useRoute';
import { IndicesTicker } from '../components/IndicesTicker';
import { Briefcase, Home, Moon, Newspaper, Search, Settings, Sun } from '../components/icons';

const NAV: Array<{ name: Route['name']; path: string; label: string; Icon: typeof Home }> = [
  { name: 'home', path: '/', label: 'Home', Icon: Home },
  { name: 'news', path: '/news', label: 'News', Icon: Newspaper },
  { name: 'discover', path: '/discover', label: 'Discover', Icon: Search },
  { name: 'portfolio', path: '/portfolio', label: 'Portfolio', Icon: Briefcase },
  { name: 'settings', path: '/settings', label: 'Settings', Icon: Settings },
];

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const { state, dispatch } = useApp();
  const active = route.name === 'company' ? 'portfolio' : route.name;
  const dark = state.prefs.theme === 'dark' || (state.prefs.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className="min-h-dvh md:flex">
      {/* Desktop sidebar */}
      <aside className="hidden w-56 shrink-0 border-r border-rule bg-paper p-5 md:flex md:flex-col dark:border-line-dark dark:bg-card-dark">
        <div className="mb-8 font-display text-2xl font-bold tracking-tight">StockBrief</div>
        <nav className="space-y-1" aria-label="Main">
          {NAV.map(({ name, path, label, Icon }) => (
            <a
              key={name}
              href={`#${path}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(path);
              }}
              aria-current={active === name ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg border-l-[3px] px-3 py-2.5 text-sm font-medium ${active === name ? 'border-navy-700 bg-navy-50 text-navy-800 dark:border-navy-300 dark:bg-white/5 dark:text-white' : 'border-transparent text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/5'}`}
            >
              <Icon size={18} /> {label}
            </a>
          ))}
        </nav>
        <p className="mt-auto text-xs text-slate-500">Not investment advice. Your data stays in this browser.</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <IndicesTicker />
        {/* Mobile top bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-rule bg-paper/95 px-4 py-2.5 backdrop-blur md:hidden dark:border-line-dark dark:bg-card-dark/95">
          <span className="font-display text-xl font-bold tracking-tight">StockBrief</span>
          <button
            type="button"
            className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={() => dispatch({ type: 'prefs/set', patch: { theme: dark ? 'light' : 'dark' } })}
            data-theme={state.prefs.theme}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-4 md:pb-10 md:pt-8">{children}</main>

        {/* Mobile bottom navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] md:hidden dark:border-line-dark dark:bg-card-dark" aria-label="Main">
          <ul className="grid grid-cols-5">
            {NAV.map(({ name, path, label, Icon }) => (
              <li key={name}>
                <a
                  href={`#${path}`}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(path);
                  }}
                  aria-current={active === name ? 'page' : undefined}
                  className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${active === name ? 'text-navy-700 dark:text-navy-200' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  <Icon size={20} />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </div>
  );
}
