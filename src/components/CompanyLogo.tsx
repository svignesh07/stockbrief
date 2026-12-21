import { useState } from 'react';
import type { Company } from '../types';
import { useApp } from '../hooks/useApp';
import { createDefaultCompanies } from '../data/defaultCompanies';

/**
 * Company logo.
 *
 * Always works offline: if no logo can be loaded it shows a monogram built from
 * the company name. When "Show company logos" is on, the browser asks the
 * company's OWN website for its icon (falling back to Google's favicon service for the domain only), which
 * means that site can see a normal page request from your IP. Nothing about
 * your portfolio is sent. Turn it off in Settings for initials only.
 *
 * Logos are trademarks of their owners; they are loaded from the owner's site,
 * not bundled or redistributed by StockBrief.
 */

const PALETTE = ['#36489a', '#1b7a4b', '#9a6f10', '#7a3b7e', '#0f6b73', '#8a3b2e', '#4a5568'];

function colorFor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length] as string;
}

export function initialsOf(name: string, symbol: string): string {
  const words = name
    .replace(/\b(limited|ltd|pvt|private|the|of)\b\.?/gi, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.length >= 2 ? (words[0]?.[0] ?? '') + (words[1]?.[0] ?? '') : (words[0] ?? symbol).slice(0, 2);
  return letters.toUpperCase();
}

// Remembers which candidate worked per domain for this tab, so a failing URL is not retried.
const DEFAULT_SITES = new Map(createDefaultCompanies().flatMap((c) => (c.website ? [[c.symbol.toUpperCase(), c.website] as const] : [])));

const resolved = new Map<string, number>();

function candidates(domain: string): string[] {
  return [
    `https://${domain}/apple-touch-icon.png`,
    `https://${domain}/favicon.ico`,
    // Last resort: many sites block or lack these files. Google's favicon service sees the domain only.
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain.startsWith('www.') ? domain : 'www.' + domain)}&sz=128`,
  ];
}

/** Initials badge. Needs no app context, so long lists of it can be memoised cheaply. */
export function Monogram({ name, symbol, size = 40 }: { name: string; symbol: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-lg font-semibold text-white"
      style={{ width: size, height: size, background: colorFor(symbol), fontSize: Math.round(size * 0.38) }}
      data-testid="logo-monogram"
      aria-hidden="true"
    >
      {initialsOf(name, symbol)}
    </span>
  );
}

export function CompanyLogo({ company, size = 40 }: { company: Pick<Company, 'name' | 'symbol' | 'website'>; size?: number }) {
  const { state } = useApp();
  // Saved companies from older versions may lack a website; use the default's.
  const domain = company.website ?? DEFAULT_SITES.get(company.symbol.toUpperCase());
  const enabled = state.prefs.showLogos && !!domain;
  const [index, setIndex] = useState(() => (domain ? (resolved.get(domain) ?? 0) : 0));
  const urls = domain ? candidates(domain) : [];
  const url = enabled ? urls[index] : undefined;

  const box = { width: size, height: size };
  if (url) {
    return (
      <span className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-rule bg-white dark:border-line-dark" style={box} data-testid="logo-img">
        <img
          src={url}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-full w-full object-contain p-1"
          onLoad={(e) => {
            const img = e.currentTarget;
            // A 1x1 or tiny placeholder is not a logo.
            if (img.naturalWidth <= 16) setIndex(urls.length);
            else if (domain) resolved.set(domain, index);
          }}
          onError={() => setIndex((i) => i + 1)}
        />
      </span>
    );
  }
  return <Monogram name={company.name} symbol={company.symbol} size={size} />;
}
