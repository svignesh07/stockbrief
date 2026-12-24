# StockBrief

A personal, **zero-cost, local-first** investment news briefing for Indian retail investors. It helps you spend 5-10 minutes each morning on what matters to the companies you own or follow, and hides the rest.

**🚀 Live app: [svignesh07.github.io/stockbrief](https://svignesh07.github.io/stockbrief/)**

> *Show me what matters to my investments. Hide everything else.*

StockBrief is **not** a trading app and **not** a recommendation engine. It never produces buy/sell instructions. It shows no live quotes: your net worth uses **delayed prices from a scheduled snapshot**, with the time stamped next to it.

- Static website: React + TypeScript + Vite + Tailwind CSS. No backend, no database, no API keys, no accounts, no paid services.
- Your portfolio, thesis, notes and saved stories live only in your browser (`localStorage`), as does a timestamp of your last visit (used for "Since your last visit").
- Installable on Android (PWA) and usable offline with the last news it collected.

---

## Features

| Area | What it does |
|---|---|
| Home | A hero with your net worth (Current, larger, and Invested; both start at 0), companies followed, how many need attention, and when data was last refreshed. **Since your last visit** (new stories per company, counted against the previous visit, which ends after 30 idle minutes). **Needs attention**: one card per company with high-priority news in the last 48 hours or a split / bonus in the last 90 days (counts and topics only, no story text). **Portfolio pulse** (when you hold shares): your holdings ranked by their rupee effect on the last trading day (shares x price change), each with up to two related headlines from the last 48 hours, a split / bonus notice, and a "no news found in our sources" tag on a move of 3% or more with no headline. It says which holdings are not counted and why (no price, bought on the trading day, recent split or bonus, an implausible move) and when the prices are from; no recommendations. **Movers** from the delayed prices: companies you only watch, and the NIFTY 500, leaving out split-affected ones. Your companies as tiles. Refresh button. |
| Menu & About | A hamburger menu (every screen size) holds About, Settings and the theme switch (System / Light / Dark). The About page explains what the app is, where the news comes from, how stories are rated and its limits. |
| Fresh news cadence | Two scheduled lanes: a **fast lane every 30 minutes** (publisher feeds and two last-hour Google News market searches, headlines only) and a **full lane every 3 hours** (prices, splits and the company-news rotation too). The app re-reads the published file every 10 minutes while it is open, and Refresh does it on demand. New stories usually appear within about an hour; GitHub can delay a scheduled run, so it is best effort. The app says so on Home, in Settings and on the About page. |
| Honest data state | Offline, stale (>24h), never-collected and failed-source states are shown explicitly. No fabricated news, ever. |
| Discover (watchlist) | Starts empty. A Watchlist tab (one-tap Remove with Undo) plus a browsable NIFTY 500 list; companies outside the list can be added by hand. Each watched company shows its delayed price and change since the previous close (the same on Home tiles and company pages); after a recent split or bonus the change is left out, and a company with no quote (outside the NIFTY 500) shows no price. Companies are not edited after adding: remove and re-add. |
| Portfolio | Your net worth at the latest delayed prices (with gain/loss, today's change and the "as of" time), plus what you bought: add holdings (company, quantity, price, date), **record sales** (the oldest shares are treated as sold first, which sets what you still hold, its cost and the realized gain; a sale larger than your recorded purchases is rejected; fully sold companies show "Sold out" with the realized amount), **import a broker CSV** (a holdings export or a trades file: the file is read in your browser and never uploaded; columns such as symbol or company name, quantity, average price, date and buy/sell are detected and can be corrected; every row is shown with what was understood before anything is added; exact duplicates are skipped, so importing twice is harmless, or you can replace what you have for the companies in the file), multiple purchases per company with weighted average cost. Holdings without a price are counted at cost and marked. Each company page also holds a thesis, horizon and notes. Interactive charts ([Recharts](https://recharts.org), MIT): money invested over time (6M / 1Y / All), month-by-month rhythm, a donut + ranked list of allocation by company or sector, and milestone progress. Every chart has a hover/tap tooltip and a table view. |
| Relevance | Company-name, alias and ticker matching (short tickers like `IDEA` need market context such as `NSE: IDEA`), plus sector keywords. Unrelated stories are dropped. |
| De-duplication | Headline normalisation, synonym collapsing, token similarity, time window, period/figure guards. Five outlets on one incident become **one event** with five links; different events about the same company are **not** merged. |
| Classification | Transparent keyword rules for priority (CRITICAL/HIGH/MEDIUM/LOW), sentiment (POSITIVE/NEGATIVE/NEUTRAL/MIXED) and 17 categories. Every card explains *why* it got its priority. **Rule-based, not AI.** |
| Impact explanation | What happened, why it may matter, positive/negative implications, what to monitor, thesis relevance. Separates **verified facts** (official sources only), **media-reported claims** and **system-generated interpretation**. |
| Company pages | Timeline, Important / Positive / Negative / Official / Industry / Saved views, 24h / 48h filters, thesis and notes. |
| Search & filters | Company, headline, keyword, priority, sentiment, source, category, date, relevance, saved, unread. |
| Data control | Export JSON, import JSON (validated, with confirmation), reset. |
| Company logos | Each company shows its logo, loaded from **its own website** (no third-party logo service), with an initials fallback that always works offline. Add or change the website in the company form; turn logos off in Settings. Logos belong to their owners and are not bundled. |
| PWA | Manifest, icons (incl. maskable), service worker, offline app shell, offline news from last collection. |
| Demo mode | Optional, clearly labelled fictional stories (`[DEMO]` prefix + DEMO badge + banner, no links). Off by default. |

---

## Quick start

Requires Node.js 20+ and internet access for the first `npm install`.

```bash
npm install
npm run dev          # http://localhost:5173
```

Other commands:

```bash
npm run typecheck    # tsc for app + scripts/tests
npm test             # unit tests (node:test via tsx, no extra deps)
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/ locally (service worker only runs in the built app)
npm run fetch-news   # build public/data/news-feed.json from the feeds (needs internet)
```

**Live news in development:** `npm run dev` starts a small helper inside the dev server (see `vite.config.ts`) that fetches the feeds with Node on your own machine (no CORS) and writes `public/data/news-feed.json`. It runs when the server starts, and the **Refresh news** button re-runs it. The first run takes about 20 seconds (feeds are fetched politely, one at a time). Watch the terminal for lines starting with `[news]`: they show which feeds worked or failed and why. If your network or firewall blocks the feeds, the app says so under Settings > News sources instead of inventing news. For a production preview use `npm run fetch-news` first, then `npm run build && npm run preview`.

---

## News sources: what works and what doesn't (honest status)

A browser cannot read most news feeds directly: publishers do not send CORS headers. A static site with no backend therefore uses a **scheduled snapshot**:

1. `npm run fetch-news` (Node, no CORS) reads the feeds below and writes `public/data/news-feed.json`, keeping only stories that mention a tracked company or its sector keywords.
2. In CI, the GitHub Actions workflow does this and deploys the result: a quick headlines-only run every 30 minutes (`npm run fetch-headlines`) and the full run every 3 hours. Locally you run it yourself.
3. The app loads that same-origin file, so there is no CORS problem. This is the "external processing" step; it is free.

| Source | Path | Status |
|---|---|---|
| Scheduled snapshot (`data/news-feed.json`) | Same-origin fetch | **Primary live path.** Only as fresh as the last run. |
| RBI press releases RSS (official) | Snapshot; also direct browser attempt | Direct attempt reports its failure if blocked. Only releases naming a tracked company are kept. |
| Google News RSS per-company search | Per-company files built by the workflow (optional direct) | Headlines + links only. Unofficial, community-documented feed; Google may change it. Links go through news.google.com to the publisher. |
| Publisher section feeds: ET (Markets, Industry, Companies), Mint (Markets, Companies), The Hindu (Business, Industry), BusinessLine (Markets, Companies), Rediff.com (Money, News), CNBC TV18 (Markets, Business), Business Today, NDTV Profit (via its feedburner feed) | Snapshot (optional direct) | Headline + link + <=280-char snippet only. One request per feed per run, fetched whole and matched against whatever you follow in the browser, so they cover all NIFTY 500 companies without per-company searches, but only the companies the publisher actually wrote about. The previous snapshot is carried forward through the Actions cache, so 48 hours accumulate. India Today (no current business feed), Business Standard, Moneycontrol and Zee Business (HTTP 403), Financial Express (no real feed) and the direct NDTV Profit feed (403) are not available; Times of India, Hindustan Times, Indian Express, Zee Business and ThePrint were tested and rarely name a listed company, so they are not used. |
| **NSE corporate announcements** | **Not used** | Undocumented endpoints, session cookies, no CORS, bot protection. Use the "Open on NSE" link on each company page. |
| **BSE corporate announcements** | **Not used** | Unofficial JSON endpoints needing header spoofing; would mean working around access controls. |
| Company IR pages | **Not used** | No standard format; the adapter interface (`src/news/adapters.ts`) is ready for per-company adapters. |

**Important caveats**

- The feed URLs were written from public documentation and **could not be fetched from the sandbox this project was built in** (no outbound access). Treat each as unverified until your first `npm run fetch-news`; the **Settings > News sources** screen shows per-source success/failure and the reason. A failing feed is skipped and never breaks the app.
- Because official exchange filings are not available, **verified facts will usually be empty** except for RBI releases. Most stories will be labelled *media-reported*.
- Publisher feeds are intended for personal, non-commercial use with attribution. StockBrief stores the headline, link, publisher and time only (no summary text), never full articles. Check each publisher's current terms before deploying a public copy.
- Direct browser fetches are off by default except the RBI probe. You can supply **your own** CORS proxy (e.g. a free Cloudflare Worker you control) in Settings; none is used otherwise.

### Company news for all of NIFTY 500 (throttle-safe)

`scripts/fetch-company-news.ts` writes one small file per company (`public/data/news/<SYMBOL>.json`, newest 12 stories from the last 48 hours, chosen publishers only) plus `news/index.json`. The app downloads only the files for companies you follow. Two search engines are used, **Google News** and **Bing News** (Bing is restricted to your chosen publishers' sites, which it honours; Google is not, so its results are filtered afterwards). Each has its own budget and its own throttle state, so a block from one never stops the other. Searches are gentle, because shared runner IPs are easy to throttle:

- **Failover:** if one engine is paused (or stops early on a throttling signal), the other takes over its unused searches, up to 26 for Google and 60 for Bing per run, so a pause no longer halves coverage.
- **Budget:** 20 Google searches and 50 Bing searches per run (Google throttled a run of 32 after 9 searches; Bing took 60 cleanly but was blocked after 63 more in a run of 120, so it stays at 50), stalest companies first (the companies in `config/priority-companies.json` first, capped at half the budget). That is 560 searches a day (160 + 400), so all 500 companies are refreshed about once a day. This budget is an experiment: if either engine throttles, it stops at once and pauses.
- **Pace:** one request at a time with a random 10-20 s pause.
- **Stops at the first throttling signal** (HTTP 429/403/503 or a block page) and stays quiet for 6 h, doubling up to 48 h if it keeps happening. Shards already collected are never deleted.
- **No repeats:** nothing is re-searched within 6 h, and back-to-back automatic runs (for example pushes) make no requests. The index and files are carried between runs in the Actions cache.
- **No bulk fetch:** there is deliberately no "fetch all 500 now" option, because a burst is what gets an IP blocked (a first attempt was throttled after 17 searches at 2.5-4.5 s). Put the companies you care about in `config/priority-companies.json` (a list of symbols) to have them searched first.
- Companies outside NIFTY 500 are searched only if listed in `config/extra-companies.json`:

```json
[{ "name": "Example Ltd", "symbol": "EXAMPLE", "aliases": ["Example"], "industryKeywords": ["example sector"] }]
```

### Less noise: 48 hours, a few publishers

The same story is usually carried by dozens of outlets, so only these publishers are collected (`src/news/publishers.ts`): The Hindu (incl. BusinessLine), The Economic Times, Mint, Rediff.com, NDTV Profit, India Today, CNBC TV18 and Business Today. Stories from every other outlet are dropped when the news files are built, so they are never stored or downloaded. Official sources such as RBI are always kept. In Settings > Publishers you can untick any of them (publishers added after you first saved your settings start unticked).

Only the last **48 hours** of news is collected and cached; the app's time filters are 24 hours and 48 hours.

---

## Prices (net worth)

`scripts/fetch-prices.ts` builds `public/data/prices.json` (latest price and previous close for every NIFTY 500 company) from Yahoo Finance's **unofficial** `spark` endpoint. Only the scheduled workflow / your own machine ever calls it; the browser just reads the static file. It is called sparsely:

- **Batched**: ~20 symbols per request, about 25 requests for the whole list.
- **Skipped when recent**: not again within 3 hours of the stored file.
- **Skipped when final**: when the NSE market is closed and the stored file is already from after the last close (see `src/services/marketHours.ts`; holidays are not modelled).
- **Cached between workflow runs** (`actions/cache`), so pushes do not trigger extra calls. `indices.json` follows the same rules.
- It stops at the first HTTP 429/403 and keeps what it has. `npm run fetch-prices -- --force` overrides the skips.

Limits: delayed/end-of-day, NSE symbols only (a company without a price is counted at cost and marked), and splits/bonus issues are not adjusted automatically (see the next section). The endpoint is unofficial and may change or throttle.

## Splits and bonuses

A split or bonus issue changes the price per share and the number of shares by the same factor, so a purchase entered at the old numbers makes a holding look like a crash. `scripts/fetch-actions.ts` builds `public/data/actions.json` (splits and bonuses in the last 180 days) from the same unofficial Yahoo endpoint (`chart`, `events=splits`; Yahoo reports a bonus as a split, so the two cannot be told apart). The app flags affected companies with a flag chip on rows, a note on the company page that says what to check in your purchases, and an entry under "Needs attention" on Home (last 90 days).

- **Once a day**: the endpoint does not batch (one request per company), so the script skips unless the stored file is over 20 hours old, and the workflow caches the file between runs.
- **Gentle**: one request at a time with a pause; it stops at the first HTTP 429/403 and keeps what it has. `npm run fetch-actions -- --force` overrides the daily skip.
- **Limits**: past actions only (no upcoming ones), splits and bonuses only (no demergers or rights issues), and nothing is adjusted for you: the note tells you what to change. NSE and BSE were tried and refuse automated requests, so their calendars (including results dates) are not used.

## Data limitations

- **No prices.** No verified, permitted free source exists for them, so none are shown. Portfolio figures are your own purchase cost (quantity x price you entered), never market value or P&L.
- **Classification is keyword matching.** It misses sarcasm, negation and unusual phrasing, and can mislabel. Read the original source.
- **Impact text is generic per event type**, not analysis of the company.
- De-duplication is deliberately conservative: it prefers showing an extra card over wrongly merging two events.
- No background collection on Android when the app is closed. No push notifications or email (out of scope).
- The service worker caches the app shell; news is cached in `localStorage` (last ~800 items, 48 hours).

## Privacy

No personal portfolio information is uploaded anywhere. There is no server, analytics or account. The only network traffic is downloading public news data (the snapshot file, and any direct feeds you enable). Clearing site data removes your information, so use **Settings > Export JSON** for backups. Exports contain your portfolio and notes: keep them private.

---

## Deploying to GitHub Pages (optional, free)

Skip this if you only want to run it locally.

1. Push this folder to a GitHub repository (default branch `main`).
2. Repo **Settings > Pages > Source: GitHub Actions**.
3. The workflow `.github/workflows/deploy.yml` runs on push, manually, every 3 hours (full lane: fetch news, splits and company news, typecheck, test, build, deploy) and every 30 minutes in between (fast lane: fetch headlines, build, deploy; no typecheck or tests, no company searches). Runs queue and never cancel one another, so a fast run cannot interrupt a company-news run. Fast-lane headlines are kept in a small `headlines-` cache, which both lanes save.
4. Open `https://<user>.github.io/<repo>/` and, on Android Chrome, use the menu > **Install app**.

The build uses a relative base (`./`) and hash routing, so it works under any repo name. Note a public site also publishes the news snapshot; your portfolio still never leaves your browser.

GitHub's free tier: scheduled workflows can be delayed or paused after 60 days of repo inactivity; public repos have generous Actions minutes, private repos have a monthly quota.

## Project structure

```
src/
  components/    UI pieces (EventCard, Badges, Forms, StatusBanner, icons...)
  pages/         Dashboard, CompanyPage, PortfolioPage, DiscoverPage, NewsPage, AboutPage, SettingsPage
  layouts/       Shell (mobile tab bar / desktop sidebar)
  services/      portfolio maths, relevance matching, store (reducer, persistence, import/export)
  news/          source registry, adapters, RSS parser, collector, pipeline, filters
  classification/ rule-based classifier + impact templates
  deduplication/ similarity + event grouping
  hooks/         app context, hash router
  data/          default companies, labelled demo stories
  types/ utils/ styles/
public/          manifest.json, sw.js, icons/, data/news-feed.json
scripts/         fetch-news.ts
tests/           node:test suites
.github/workflows/deploy.yml
```

## Engineering decisions

- **Hash routing** so GitHub Pages needs no rewrite rules.
- **Hand-written service worker** instead of `vite-plugin-pwa`: three behaviours, ~80 lines, no dependency. The page hands the worker its already-loaded files so the offline shell works after the very first visit. News is intentionally not cached by the worker, so an offline "refresh" is never reported as successful.
- **Local icon set** (`src/components/icons.tsx`) with Lucide-compatible names and styling, to keep runtime dependencies to React only. To use the real library: `npm i lucide-react` and replace that file's contents with `export * from 'lucide-react';`.
- **Money in integer paise** to avoid floating-point drift.
- **Imported/loaded JSON is sanitised** field by field; corrupt storage is backed up, not silently destroyed.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Home shows "No news has been collected yet" | The news file has not been generated. In dev, press **Refresh news** and watch the terminal for `[news]` lines. Otherwise run `npm run fetch-news`. Check Settings > News sources. This is not a browser CORS problem: feeds are fetched by Node, not the browser. |
| Every feed shows FAILED in the terminal | Your network, VPN, proxy or firewall is blocking outbound requests from Node. Allow the hosts, or set `HTTPS_PROXY`. |
| A logo shows initials | The company site has no usable icon at `/apple-touch-icon.png` or `/favicon.ico`, or logos are off in Settings. Remove the company and add it again with its website filled in. |
| "News may be out of date" banner | Snapshot older than 24h. The scheduled workflow may be delayed/paused, or you have not re-run `fetch-news`. |
| A source shows FAILED | Feed URL changed, blocked you, or (for direct fetches) CORS. Failures are isolated; others still work. |
| Changes lost on close | Browser is blocking localStorage (private mode). Use Export JSON. |
| App won't update after deploy | Service worker cache: hard-reload, or bump `VERSION` in `public/sw.js`. |
| Service worker not active in `npm run dev` | By design; use `npm run build && npm run preview`. |
| `IDEA` stories missing | Short tickers match only with context (`NSE: IDEA`); the company name "Vodafone Idea" matches normally. |

## Not investment advice

StockBrief is an information tool. Nothing in it is a recommendation to buy, sell or hold any security.
