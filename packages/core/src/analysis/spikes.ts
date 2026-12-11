/**
 * Spending spikes: the categories of a month that rose by more of the same, the filter the alert (alerts.ts) and the
 * first page's findings (insights.ts) share, so the two never disagree. A spike is told from the usual view of the
 * spending change (`categoryRises`, ADR 0013): the category, what it cost and its usual level are the report's, and so
 * are the month, the base months, the one-offs, the gate and the noise test. This filter decides the rest: how large a
 * rise in purchases is worth a warning, and that a month which is high every year is none.
 */
import { getCategory } from "../categories.ts";
import { categoryRises, type MonthRises } from "./change.ts";
import { SPIKE_MIN_CENTS, SPIKE_MIN_PURCHASES, SPIKE_RATIO } from "../thresholds.ts";
import type { AnalysisContext } from "./context.ts";

const CHRISTMAS = new Set(["shopping", "home", "kids", "gifts_donations", "groceries", "alcohol"]);
const SUMMER = new Set(["travel", "entertainment"]);
/** Months (1–12) when a category is high every year in Finland: Christmas, the summer holiday. */
const SEASONAL = new Map<number, ReadonlySet<string>>([
  [12, CHRISTMAS],
  [6, SUMMER],
  [7, SUMMER],
  [8, SUMMER],
]);

const sureRows = new WeakMap<AnalysisContext, AnalysisContext>();

/** The context without the rows filed by a guess (fallback-guess.ts): an alert is built on what was recognised, not on a guess. */
function withoutGuesses(ctx: AnalysisContext): AnalysisContext {
  let sure = sureRows.get(ctx);
  if (!sure) {
    sure = { ...ctx, txs: ctx.txs.filter((t) => t.categorySource !== "fallback") };
    sureRows.set(ctx, sure);
  }
  return sure;
}

/** The month's usual view with the rises that are spikes, the largest rise first; null when the history gives the month no usual view. */
export function categorySpikes(ctx: AnalysisContext, month: string): { found: MonthRises; spikes: MonthRises["rises"] } | null {
  const found = categoryRises(withoutGuesses(ctx), month);
  if (!found) return null;
  const season = SEASONAL.get(Number(month.slice(5, 7)));
  const spikes = found.rises
    .filter((r) => {
      // uncategorised rows are no category to act on, and a loan payment is no purchase
      if (r.category === "other" || getCategory(r.category).kind === "debt") return false;
      // a spike is more of the same: several purchases, most of what the category rose by, and beyond every usual
      // month (fuel swings from 60 € to 330 €; a new level is told in its first month and then by the report)
      if (r.purchases < SPIKE_MIN_PURCHASES || 2 * r.moreCents < r.changeCents || !r.peak) return false;
      // on its own it is worth a line in the report, 50 € and half as much again as usual
      if (r.moreCents < Math.max(SPIKE_MIN_CENTS, found.gateCents) || r.expectedCents + r.moreCents <= SPIKE_RATIO * r.expectedCents) return false;
      // the same month a year ago moved as far; without a year of history, Christmas presents and summer trips are still no surprise
      return !r.season && (r.yearAgoCents !== null || !season?.has(r.category));
    })
    .sort((a, b) => b.moreCents - a.moreCents || a.category.localeCompare(b.category));
  return { found, spikes };
}
