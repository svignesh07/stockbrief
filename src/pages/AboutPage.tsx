import { navigate } from '../hooks/useRoute';
import { AUTO_REFRESH_MINUTES, HEADLINES_REFRESH_MINUTES, SNAPSHOT_REFRESH_HOURS } from '../news/sources';
import { ShieldCheck } from '../components/icons';

const REPO_URL = 'https://github.com/svignesh07/stockbrief';

export function AboutPage() {
  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-2xl font-bold">About StockBrief</h1>
        <p className="muted mt-1">Show me what matters to my investments. Hide everything else.</p>
      </header>

      <section className="card space-y-2" aria-label="What it is">
        <h2 className="font-semibold">What it is</h2>
        <p className="text-sm">
          A personal, zero-cost news briefing for Indian retail investors. You build a watchlist in Discover and record what you own in Portfolio, and StockBrief shows the news that concerns those companies, groups duplicate reports into one event and explains why a story was rated the way it was.
        </p>
        <p className="text-sm">
          It is <strong>not</strong> a trading app or a recommendation engine. It never says buy or sell, and it shows no stock prices.
        </p>
      </section>

      <section className="card space-y-2" aria-label="Where the news comes from">
        <h2 className="font-semibold">Where the news comes from</h2>
        <p className="text-sm">
          Browsers cannot read most news sites directly, so a scheduled GitHub workflow collects headlines from public RSS feeds and Google News searches and publishes them as a file next to this app. The headlines in that file are <strong>refreshed about every {HEADLINES_REFRESH_MINUTES} minutes</strong>, and the heavier work (prices, splits and the per-company searches) runs <strong>every {SNAPSHOT_REFRESH_HOURS} hours</strong>. This app re-reads the file every {AUTO_REFRESH_MINUTES} minutes while it is open, and Refresh does it on demand. It cannot be newer than the last run, and GitHub can delay a scheduled run, so a new story usually shows up within an hour, not instantly.
        </p>
        <p className="text-sm">
          Only the headline, the publisher, the time and the link are kept. Every card links to the original article. See Settings for the status of each source.
        </p>
      </section>

      <section className="card space-y-2" aria-label="Prices and net worth">
        <h2 className="font-semibold">Prices and net worth</h2>
        <p className="text-sm">
          Your net worth is your share count times the latest price in a small file that the same scheduled job builds from a free public source. It is delayed, not live, and it is for context, not trading. The app itself never contacts that source, and the job calls it sparingly (a few batched requests, at most every few hours, and not again once a post-close price is stored). The time the prices are from is always shown next to the number.
        </p>
        <p className="text-sm">
          The same job also checks once a day for recent splits and bonus issues, because they change the price per share and the number of shares by the same factor and can make a holding look like a loss. Companies affected in the last 90 days carry a flag.
        </p>
      </section>

      <section className="card space-y-2" aria-label="How stories are rated">
        <h2 className="font-semibold">How stories are rated</h2>
        <p className="text-sm">
          Priority, sentiment and category come from transparent keyword rules, not AI. Each card lists the rules that fired. Treat them as a way to sort your reading, not as a verdict. Reports using words like &ldquo;reportedly&rdquo; are marked as hedged, and only official sources count as verified facts.
        </p>
      </section>

      <section className="card space-y-2" aria-label="Your data">
        <h2 className="flex items-center gap-1.5 font-semibold">
          <ShieldCheck size={16} /> Your data
        </h2>
        <p className="text-sm">
          Your watchlist, holdings, notes, saved stories and the time of your last visit (for "Since your last visit") live only in this browser. There is no account and no server, and nothing about your portfolio is uploaded. Clearing site data erases it, so use Export in Settings to keep a backup.
        </p>
      </section>

      <section className="card space-y-2" aria-label="Limits">
        <h2 className="font-semibold">Limits</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          <li>Not investment advice. Do your own research before making any decision.</li>
          <li>Net worth uses delayed prices from an unofficial free source, so it can be missing or out of date. A holding without a price is counted at what you paid and is marked.</li>
          <li>Splits and bonus issues are flagged (recent ones only, from the same unofficial source) but never adjusted for you. If your share count changed, update your purchase as the note on the company page says. Upcoming splits, demergers and rights issues are not covered.</li>
          <li>Company-specific searches cover a fixed set of companies; others appear when a market feed mentions them.</li>
          <li>Exchange filings (NSE/BSE) are not fetched. Each company page links to them.</li>
        </ul>
      </section>

      <p className="muted text-sm">
        Source code:{' '}
        <a className="link" href={REPO_URL} target="_blank" rel="noopener noreferrer">
          github.com/svignesh07/stockbrief
        </a>
        {' · '}
        <button type="button" className="link" onClick={() => navigate('/settings')}>
          Settings
        </button>
      </p>
    </div>
  );
}
