/**
 * Registers the hand-written service worker (public/sw.js).
 *
 * Why not vite-plugin-pwa? The shell needs only three behaviours (cache the
 * app files, cache the news snapshot, serve the shell offline), and a ~100 line
 * worker keeps the project dependency-free and easy to audit.
 *
 * The worker can only cache files it sees going through it. Files fetched
 * before it took control (the very first visit) are therefore handed to it
 * explicitly via postMessage so the offline shell works after the first load.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL;
    navigator.serviceWorker
      .register(`${base}sw.js`, { scope: base })
      .then(() => navigator.serviceWorker.ready)
      .then((reg) => {
        const urls = performance
          .getEntriesByType('resource')
          .map((e) => e.name)
          .filter((u) => u.startsWith(window.location.origin))
          .concat(window.location.href.split('#')[0] ?? window.location.href);
        reg.active?.postMessage({ type: 'CACHE_URLS', urls });
      })
      .catch(() => {
        /* the app works fine without a service worker */
      });
  });
}
