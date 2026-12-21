import { useEffect, useState } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'news' }
  | { name: 'portfolio' }
  | { name: 'discover' }
  | { name: 'settings' }
  | { name: 'about' }
  | { name: 'company'; id: string };

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#/, '').split('?')[0] ?? '';
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'news') return { name: 'news' };
  if (parts[0] === 'discover') return { name: 'discover' };
  if (parts[0] === 'portfolio') return { name: 'portfolio' };
  if (parts[0] === 'settings') return { name: 'settings' };
  if (parts[0] === 'about') return { name: 'about' };
  if (parts[0] === 'company' && parts[1]) return { name: 'company', id: decodeURIComponent(parts[1]) };
  return { name: 'home' };
}

export function navigate(path: string): void {
  window.location.hash = path;
  window.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
