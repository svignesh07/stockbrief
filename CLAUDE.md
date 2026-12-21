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
- Repo uses **SHA-256 git objects**; the workflow checks out manually (do not "fix" it back to `actions/checkout`).
- Git author for this repo is `svignesh07` (noreply email). Keep the user's name and email out of external requests.

## Layout
- `src/pages/` Dashboard (Home), News, Discover (+ watchlist), Portfolio, CompanyPage, Settings, About. `src/components/` shared UI, `charts/` Recharts.
- `src/news/` collection pipeline: `sources.ts` (feeds), `adapters.ts`, `publishers.ts`, `schedule.ts` (LIMITS, planRun, runGate, failoverExtra), `merge.ts`, `collector.ts`, `filters.ts`.
- `src/services/` relevance matching, networth, portfolio, marketHours. `src/classification/` priority/sentiment rules.
- `scripts/` workflow jobs. `config/priority-companies.json` (searched first; keep <= ~30) and `extra-companies.json`.
- `public/data/{news-feed,prices,indices}.json` and `public/data/news/` are **generated and git-ignored**; never read them whole (large), use `node -e` to summarise.
- State lives in localStorage (`stockbrief:state:v1`).

## Company news (scripts/fetch-company-news.ts)
Two providers, Google News (budget 20/run) and Bing News (120/run), each with its own cool-down. If one is paused the other takes over its unused budget (ceilings 26 / 140). Runs every 3 h (`17 */3 * * *`) and on push; a push inside the 2 h gap makes no searches. Explicit `budget` disables failover.

## Conventions
- Placeholder text and examples in inputs must be generic (no real company names or prices).
- Keep docs in step: README and `src/news/sources.ts` descriptions mention the budgets and cadence.
- Prefer targeted reads (`Grep`, line ranges) over opening whole files; `nifty500.ts` and `demoNews.ts` are big data files.
