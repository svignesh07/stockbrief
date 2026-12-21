import { readFile } from 'node:fs/promises';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import type { Company } from './src/types';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { buildIndices } from './scripts/fetch-indices';
import { buildPrices } from './scripts/fetch-prices';
import { buildSnapshot, SNAPSHOT_FILE } from './scripts/fetch-news';
import { buildCompanyNews } from './scripts/fetch-company-news';
import { LIMITS } from './src/news/schedule';

/**
 * Dev-only helper. Browsers cannot read most news feeds (no CORS), so a Node
 * process fetches them. During `npm run dev` this runs on YOUR machine, inside
 * the dev server - no cloud, nothing deployed:
 *   - on start-up it builds public/data/news-feed.json if it is missing or old
 *   - the app's Refresh button calls /__refresh-news?force=1 to rebuild it
 * It is not part of the production build.
 */
function devNews(): Plugin {
  let running: Promise<unknown> | null = null;
  const MAX_AGE_MS = 30 * 60 * 1000;

  async function ageMs(): Promise<number> {
    try {
      const j = JSON.parse(await readFile(SNAPSHOT_FILE, 'utf8')) as { generatedAt: string | null };
      return j.generatedAt ? Date.now() - Date.parse(j.generatedAt) : Infinity;
    } catch {
      return Infinity;
    }
  }

  /**
   * 1) general market feeds (a handful of requests; skipped while the file is < 30 min old)
   * 2) per-company searches for the companies you follow. Those are throttle-safe by
   *    construction (scripts/fetch-company-news.ts): nothing searched in the last 6 h is
   *    searched again, so pressing Refresh repeatedly makes no extra Google requests.
   */
  async function run(force: boolean, companies: Company[] = [], withCompanies = true): Promise<unknown> {
    while (running) await running.catch(() => undefined);
    const job = (async () => {
      const general = !force && (await ageMs()) < MAX_AGE_MS ? { ok: true, skipped: 'snapshot is recent' } : await buildSnapshot({ log: true });
      const company = withCompanies ? await buildCompanyNews({ followed: companies, manual: force, budget: LIMITS.budget }) : undefined;
      return { ok: true, general, company };
    })().finally(() => {
      if (running === job) running = null;
    });
    running = job;
    return job;
  }

  return {
    name: 'stockbrief-dev-news',
    apply: 'serve',
    configureServer(server) {
      void run(false, [], false).catch(() => undefined); // warm up the market feeds in the background
      void buildPrices({ log: false }).catch(() => undefined); // no-op unless the stored prices are old
      let lastIdx = 0;
      server.middlewares.use('/__refresh-indices', (_req, res) => {
        const go = Date.now() - lastIdx > 60_000 ? ((lastIdx = Date.now()), buildIndices()) : Promise.resolve({ ok: true });
        go.catch(() => ({ ok: false })).then((r) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(r));
        });
      });
      // Prices: the script itself skips unless the stored file is > 3 h old (or stale for the last close),
      // so pressing Refresh repeatedly does not call Yahoo repeatedly.
      server.middlewares.use('/__refresh-prices', (_req, res) => {
        buildPrices({ log: false })
          .catch(() => ({ ok: false }))
          .then((r) => {
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify(r));
          });
      });
      server.middlewares.use('/__refresh-news', (req, res) => {
        const force = (req.url ?? '').includes('force=1');
        let body = '';
        req.on('data', (d: Buffer) => (body += d));
        req.on('end', () => {
          let companies: Company[] = [];
          try {
            const parsed = JSON.parse(body || '[]') as unknown;
            if (Array.isArray(parsed)) companies = parsed as Company[];
          } catch {
            /* no watchlist sent: use defaults */
          }
          run(force, companies)
            .then((r) => {
              res.setHeader('content-type', 'application/json');
              res.end(JSON.stringify(r));
            })
            .catch((e: unknown) => {
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: String(e) }));
            });
        });
      });
    },
  };
}

// `base: './'` makes the build relocatable: it works on a GitHub Pages
// project site (https://user.github.io/repo/) without knowing the repo name.
// Routing is hash-based, so no server rewrite rules are needed.
export default defineConfig({
  base: process.env.VITE_BASE ?? './',
  plugins: [react(), tailwindcss(), devNews()],
  build: { target: 'es2020' },
  // The snapshot files are rewritten while the app runs; watching them makes Vite reload the page and wipe UI state.
  server: { watch: { ignored: ['**/public/data/**'] } },
});
