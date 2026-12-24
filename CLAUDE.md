# StockBrief

Zero-cost, local-first news briefing for Indian retail investors. React 19 + Vite + TypeScript + Tailwind v4 PWA, hash routing, hosted on GitHub Pages: https://svignesh07.github.io/stockbrief/

## Commands
- `npm run typecheck` (app + node configs), `npm test` (node:test via tsx, ~110 tests, fast), `npm run build`.
- `npm run dev` serves on :5173; its dev plugin (`vite.config.ts`) rebuilds news/prices on Refresh.
- `npm run fetch-news | fetch-prices | fetch-company-news` run the workflow scripts locally.
- Run typecheck + tests before saying a change is done. Do not commit or push unless asked.

## Hard constraints (do not propose around them)
- **No backend, no serverless proxy, no paid APIs.** The browser never calls Yahoo or any news site; only the scheduled GitHub workflow does, and the app reads static files from `public/data/`.
- News window is **48 hours**, fixed (no 24h/48h filters in the UI).
- Only these publishers are collected: The Hindu/BusinessLine, Economic Times, Mint, Rediff, NDTV Profit, India Today, CNBC TV18, Business Today (RBI always kept). Config: `src/news/publishers.ts`.
- Be gentle with Google/Bing/Yahoo: stop at the first 429/403/503, keep old data, honour cool-downs.
- The repo is a standard SHA-1 repo and the workflow uses `actions/checkout`. (It was SHA-256 for a while, with a manual checkout; it was recreated as SHA-1 on 2026-12-22.)
- Git author for this repo is `svignesh07` (noreply email). Keep the user's name and email out of external requests.

## Layout
- `src/pages/` Dashboard (Home), News, Discover (+ watchlist), Portfolio, CompanyPage, Settings, About. `src/components/` shared UI, `charts/` Recharts.
- `src/news/` collection pipeline: `sources.ts` (feeds), `adapters.ts`, `publishers.ts`, `schedule.ts` (LIMITS, planRun, runGate, failoverExtra), `merge.ts`, `collector.ts`, `filters.ts`.
- `src/services/` relevance matching, networth, portfolio, marketHours, `portfolio.ts` (`calcPosition` replays purchases and sales in date order, FIFO: remaining shares and cost, realized gain, `oversold`; `checkSale`; `costEvents` for the growth chart), `importCsv.ts` (broker CSV import: parse, column guesses, symbol/name matching, `planImport` with duplicate and oversold checks; `ImportModal.tsx` is the UI, reducer action `portfolio/import`), `actions.ts` (splits/bonuses), `visit.ts` ("since last visit"), `movers.ts` (day movers from prices; `priceInfo` for the price line shown on watchlist rows, tiles and company pages via `PriceLine` in `Common.tsx`), `pulse.ts` (Daily Portfolio Pulse: holdings ranked by rupee effect, headlines, skipped reasons). `src/components/HomeSections.tsx` holds Home's "Since your last visit", "Portfolio pulse" and "Movers". The pulse is the one place Home shows headlines (up to two per holding); Movers then covers watched companies only. `src/classification/` priority/sentiment rules.
- `scripts/` workflow jobs (`fetch-news`, `fetch-prices`, `fetch-company-news`, `fetch-actions`). `config/priority-companies.json` (searched first; keep <= ~30) and `extra-companies.json`.
- `public/data/{news-feed,prices,indices,actions}.json` and `public/data/news/` are **generated and git-ignored**; never read them whole (large), use `node -e` to summarise.
- State lives in localStorage (`stockbrief:state:v1`; caches for news, prices, actions; `stockbrief:visit:v1` for the last-visit time).

## Company news (scripts/fetch-company-news.ts)
Two providers, Google News (budget 20/run) and Bing News (50/run), each with its own cool-down. If one is paused the other takes over its unused budget (ceilings 26 / 60). Runs in the full lane every 3 h (`17 */3 * * *`) and on push; a push inside the 2 h gap makes no searches. Explicit `budget` disables failover.

## Fast lane (headlines)
`deploy.yml` has two lanes picked by the cron string (`Pick the lane` step): **full** (push, manual by default, `17 */3 * * *`) and **fast** (`47 * * * *` and `17` past the other hours, so a run every 30 min); a manual run can pick the lane (`gh workflow run deploy.yml -f lane=fast`). Fast runs `npm run fetch-headlines` (= `scripts/fetch-news.ts` only), then builds and deploys: no prices, splits, company news, typecheck or tests. Concurrency is `cancel-in-progress: false` so a fast run never kills a 20-minute company-news run. `news-feed.json` has its own `headlines-` cache (restored after the main cache, saved by both lanes); the main cache path list must not change (see the cache gotcha). Headlines only: snapshot and shard items keep title, link, publisher and time, with `summary` blank. `fetch-news.ts` also runs two Google News `when:1h` market searches (`FRESH_QUERIES`); they stop at the first 429/403/503, set `freshPausedUntil` (2 h) in `news-feed.json`, and are skipped while `news/index.json` shows Google cooling down. The app re-reads the files every `AUTO_REFRESH_MINUTES` (10) while visible, production only. Keep the cron lines, `HEADLINES_REFRESH_MINUTES`, and the copy in Home/Settings/About in step.

## Other data
- Prices: Yahoo `spark`, batched, skipped when fresh (`fetch-prices.ts`). Splits/bonuses: Yahoo `chart` with `events=splits`, one request per company, at most once a day (`fetch-actions.ts`); a bonus appears as a split. Home flags them for 90 days and the company page says what to fix in purchases; nothing is adjusted automatically.
- **Cache gotcha:** the workflow's main cache (prices, indices, news shards, news-feed) carries the company-news state. Changing its path list changes the cache identity and discards that state (this happened once and cost 200 company files and the engine cool-downs), so new data files get their own cache (see the `actions-data-` steps in `deploy.yml`).
- **Not available:** NSE (requests time out from GitHub runners), BSE (HTTP 403 Access Denied) and Yahoo's earnings calendar (needs a crumb) were all tried, so there is no results/board-meeting calendar. Do not retry them or spoof a browser to get in. GDELT (heavy 429s, empty results) and Yandex (403, paid API) were also rejected.
- Wikidata gives a website for only ~24% of NIFTY 500; company logos stay as the app's own favicon lookup (no logo images in the repo, by decision).

## Bing's limit
Bing throttled (HTTP 200 block page) after 63 searches in a manual run at budget 120, an hour after a clean run of 60. About 60 per run is the observed safe level, so Bing is 50 (ceiling 60) and Google 20 (ceiling 26). Do not raise these without watching several runs.

## Conventions
- Placeholder text and examples in inputs must be generic (no real company names or prices).
- Commit messages: do **not** add a `Co-Authored-By: Claude` trailer (the user asked to drop it; it also shows `claude` as a repo contributor). All commits are authored by `svignesh07`.
- Keep docs in step: README and `src/news/sources.ts` descriptions mention the budgets and cadence.
- Prefer targeted reads (`Grep`, line ranges) over opening whole files; `nifty500.ts` and `demoNews.ts` are big data files.
