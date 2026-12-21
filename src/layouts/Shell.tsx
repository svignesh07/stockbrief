import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useApp } from '../hooks/useApp';
import { navigate } from '../hooks/useRoute';
import type { Route } from '../hooks/useRoute';
import type { ThemePreference } from '../types';
import { IndicesTicker } from '../components/IndicesTicker';
import { Briefcase, Home, Info, Menu, Moon, Newspaper, Search, Settings, Sun, X } from '../components/icons';

// Main destinations: sidebar on desktop, bottom bar on phones.
const NAV: Array<{ name: Route['name']; path: string; label: string; Icon: typeof Home }> = [
  { name: 'home', path: '/', label: 'Home', Icon: Home },
  { name: 'news', path: '/news', label: 'News', Icon: Newspaper },
  { name: 'discover', path: '/discover', label: 'Discover', Icon: Search },
  { name: 'portfolio', path: '/portfolio', label: 'Portfolio', Icon: Briefcase },
];

// Secondary destinations live in the hamburger menu.
const MENU: Array<{ name: Route['name']; path: string; label: string; Icon: typeof Home }> = [
  { name: 'about', path: '/about', label: 'About', Icon: Info },
  { name: 'settings', path: '/settings', label: 'Settings', Icon: Settings },
];

const THEMES: Array<{ value: ThemePreference; label: string }> = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function SideMenu({ route, onClose }: { route: Route; onClose: () => void }) {
  const { state, dispatch } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/50" onMouseDown={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="flex h-full w-72 max-w-[85vw] flex-col bg-paper p-5 shadow-xl dark:bg-card-dark"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-6 flex items-center justify-between">
          <span className="font-display text-xl font-bold tracking-tight">StockBrief</span>
          <button ref={closeRef} type="button" className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10" aria-label="Close menu" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <nav className="space-y-1" aria-label="More">
          {MENU.map(({ name, path, label, Icon }) => (
            <a
              key={name}
              href={`#${path}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(path);
                onClose();
              }}
              aria-current={route.name === name ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-lg border-l-[3px] px-3 py-2.5 text-sm font-medium ${route.name === name ? 'border-navy-700 bg-navy-50 text-navy-800 dark:border-navy-300 dark:bg-white/5 dark:text-white' : 'border-transparent text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/5'}`}
            >
              <Icon size={18} /> {label}
            </a>
          ))}
        </nav>

        <div className="mt-6" role="group" aria-label="Theme">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <Sun size={14} /> Appearance
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {THEMES.map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={state.prefs.theme === t.value}
                className={`btn btn-sm ${state.prefs.theme === t.value ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => dispatch({ type: 'prefs/set', patch: { theme: t.value } })}
              >
                {t.value === 'light' && <Sun size={14} />}
                {t.value === 'dark' && <Moon size={14} />}
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <p className="mt-auto pt-6 text-xs text-slate-500">Not investment advice. Your data stays in this browser.</p>
      </aside>
    </div>
  );
}

export function Shell({ route, children }: { route: Route; children: ReactNode }) {
  const { state } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  // A company page belongs to Portfolio when owned, otherwise to Discover (watchlist).
  const companyId = route.name === 'company' ? route.id : null;
  const companyOwned = companyId ? state.companies.find((c) => c.id === companyId)?.status === 'OWNED' : false;
  const active = route.name === 'company' ? (companyOwned ? 'portfolio' : 'discover') : route.name;

  // Any navigation closes the menu (also the browser back button).
  useEffect(() => setMenuOpen(false), [route.name]);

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
        {/* Top bar: hamburger on every screen size */}
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-rule bg-paper/95 px-3 py-2 backdrop-blur dark:border-line-dark dark:bg-card-dark/95">
          <button
            type="button"
            className="rounded-lg p-2 hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
            data-testid="menu-button"
          >
            <Menu size={20} />
          </button>
          <span className="font-display text-xl font-bold tracking-tight md:hidden">StockBrief</span>
        </header>

        <main className="mx-auto w-full max-w-3xl flex-1 px-4 pb-28 pt-4 md:pb-10 md:pt-8">{children}</main>

        {/* Mobile bottom navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-paper pb-[env(safe-area-inset-bottom)] md:hidden dark:border-line-dark dark:bg-card-dark" aria-label="Main">
          <ul className="grid grid-cols-4">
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

      {menuOpen && <SideMenu route={route} onClose={() => setMenuOpen(false)} />}
    </div>
  );
}
