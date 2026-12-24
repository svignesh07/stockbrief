import type { Company } from '../types';

/**
 * Splits and bonus issues, from public/data/actions.json (built once a day by scripts/fetch-actions.ts).
 *
 * Why the app cares: when a company splits or issues bonus shares, the share price falls and the number of
 * shares rises by the same factor. A purchase entered before that date, at the old quantity and price, then
 * makes the holding look like a crash. These helpers flag the affected companies so the drop is not mistaken
 * for a loss. Yahoo reports a bonus as a split (a 1:1 bonus is a 2:1 split), so the two cannot be told apart.
 */
export interface CorporateAction {
  /** Ex-date, ISO. */
  date: string;
  /** Each old share becomes numerator / denominator new shares (2 and 1 for a 2-for-1 split or a 1:1 bonus). */
  numerator: number;
  denominator: number;
}

export interface ActionsFile {
  generatedAt: string;
  actions: Record<string, CorporateAction[]>;
}

export function parseActionsFile(json: unknown): ActionsFile | null {
  if (typeof json !== 'object' || json === null) return null;
  const j = json as Partial<ActionsFile>;
  if (typeof j.generatedAt !== 'string' || typeof j.actions !== 'object' || j.actions === null) return null;
  const actions: Record<string, CorporateAction[]> = {};
  for (const [sym, list] of Object.entries(j.actions)) {
    if (!Array.isArray(list)) continue;
    const ok = list.filter(
      (a): a is CorporateAction =>
        typeof a === 'object' && a !== null && typeof (a as CorporateAction).date === 'string' && Number.isFinite(Date.parse((a as CorporateAction).date)) &&
        Number.isFinite((a as CorporateAction).numerator) && (a as CorporateAction).numerator > 0 &&
        Number.isFinite((a as CorporateAction).denominator) && (a as CorporateAction).denominator > 0 &&
        (a as CorporateAction).numerator !== (a as CorporateAction).denominator
    );
    if (ok.length) actions[sym.toUpperCase()] = ok;
  }
  return { generatedAt: j.generatedAt, actions };
}

export const RECENT_DAYS = 90;

/** Actions for one company in the last `days` days, newest first. */
export function recentActions(file: ActionsFile | null, symbol: string, now: number, days = RECENT_DAYS): CorporateAction[] {
  const list = file?.actions[symbol.toUpperCase()] ?? [];
  const from = now - days * 24 * 3600 * 1000;
  return list.filter((a) => Date.parse(a.date) >= from && Date.parse(a.date) <= now + 24 * 3600 * 1000).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/** "2:1 split or bonus" / "1:2 consolidation". */
export function describeAction(a: CorporateAction): string {
  const ratio = `${trim(a.numerator)}:${trim(a.denominator)}`;
  return a.numerator > a.denominator ? `${ratio} split or bonus` : `${ratio} consolidation`;
}

const trim = (n: number) => String(Math.round(n * 1000) / 1000);

/** The factor by which the number of shares grows (price falls by the same factor). */
export function shareFactor(a: CorporateAction): number {
  return a.numerator / a.denominator;
}

/** Purchases recorded before the action's date, or with no date: these may still hold the old quantity and price. */
export function purchasesBefore(company: Pick<Company, 'transactions'>, a: CorporateAction): number {
  const when = Date.parse(a.date);
  return company.transactions.filter((t) => t.side !== 'SELL' && (!t.date || Date.parse(t.date) < when)).length;
}

/** One sentence for the user. */
export function adviceFor(company: Pick<Company, 'transactions'>, a: CorporateAction): string {
  const f = trim(shareFactor(a));
  const n = purchasesBefore(company, a);
  const base = `${describeAction(a)} on ${new Date(a.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}: the price per share changed by this factor, so a drop around that date is not a loss.`;
  if (!n) return base;
  return `${base} ${n} of your purchases ${n === 1 ? 'was' : 'were'} recorded before it. If ${n === 1 ? 'it still shows' : 'they still show'} the old numbers, multiply the quantity by ${f} and divide the price by ${f}.`;
}
