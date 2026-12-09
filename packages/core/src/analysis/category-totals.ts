import { getCategory } from "../categories.ts";
import { spendingLabel } from "../category-names.ts";
import { addMonths, monthEnd, monthIndex, monthOf, monthRange } from "../dates.ts";
import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { SAME_UNDER_CENTS, TINTED_CATEGORIES } from "../thresholds.ts";
import { type AnalysisContext, type AnalysisTx, spendRows } from "./context.ts";
import { spendingBase } from "./data-quality.ts";
import { largePurchases } from "./large.ts";
import { toDayRange } from "./period.ts";
import { isCompleteMonth } from "./usual.ts";

export interface CategoryTotal {
  category: string;
  label: string;
  group: string;
  kind: string;
  cents: number;
  count: number;
  share: number;
  previousCents: number;
}

/**
 * Spending (consumption + debt) per category, with the previous period alongside. Both are the rows of `spendRows`. The rows add up to the spending of
 * `current`: a category that nets below zero (a refund that came a month after its payment, or money in the user put
 * on it by hand) is a row with its minus.
 */
export function categoryTotals(current: readonly AnalysisTx[], previous: readonly AnalysisTx[] = []): CategoryTotal[] {
  const totals = new Map<string, { cents: number; count: number }>();
  for (const t of current) {
    if (!t.spend) continue;
    const e = totals.get(t.category) ?? { cents: 0, count: 0 };
    e.cents += t.spend;
    e.count += 1;
    totals.set(t.category, e);
  }
  const prev = new Map<string, number>();
  for (const t of previous) if (t.spend) prev.set(t.category, (prev.get(t.category) ?? 0) + t.spend);
  const all = spendingBase(current);
  return [...totals.entries()]
    .filter(([, e]) => e.cents !== 0)
    .map(([category, e]) => {
      const c = getCategory(category);
      return { category, label: c.label, group: c.group, kind: c.kind, cents: e.cents, count: e.count, share: all ? e.cents / all : 0, previousCents: prev.get(category) ?? 0 };
    })
    .sort((a, b) => b.cents - a.cents);
}

/** One bar of the first page's "where the money went": a category's spending so far and the same days of the month before. */
interface TopCategory {
  category: string;
  label: string;
  /** The category's spending in the period, the figure of its row in `categories`. */
  cents: number;
  /** Its share of the bar of the largest category, 0 to 1: the length the page draws. */
  barShare: number;
  /** Its share of the period's spending (`totalCents`), 0 to 1; 0 when the period has no spending. */
  share: number;
  /** The colour the category keeps on every page (`categoryTints`); null for a category outside the six largest of the year. */
  tint: number | null;
  /**
   * The same days of the period before; null when the periods cannot be compared, and for a category with a row on an
   * account the earlier period lacks: its bar would be set against a sum of fewer accounts.
   */
  previousCents: number | null;
  /** `cents` less `previousCents`: above zero the category has cost more than by the same day before. */
  changeCents: number | null;
  /** The change as the page words it: under one euro is the same, and a category with nothing before is new. null without a comparison. */
  change: "more" | "less" | "same" | "new" | null;
  /** Where `previousCents` stands on the bar's scale, 0 to 1; null without a comparison. */
  previousShare: number | null;
}


const tintsOf = new WeakMap<AnalysisContext, Map<string, number>>();

/**
 * The colour (`tint`, 1 to 6, the series of tokens.css) each of the six largest spending categories has on every page:
 * its place by everyday spending over the last twelve complete months before today, in the view the context holds, or
 * in the basis it carries (`tints`: the build ranks every view by the own view, so switching Oma and Koko talous keeps
 * every colour). A category outside them has none. The period, the filter and the running month never move it. With no complete month
 * yet, the rows of the twelve months to today rank them.
 *
 * Everyday spending is what the household buys: the categories of kind "expense" without the large purchases
 * (`largePurchases`, a car). Debt service (loans, interest, a card bill that has no breakdown, kind "debt") and transfers
 * take no colour, so the colours mark where everyday money goes.
 */
export function categoryTints(ctx: AnalysisContext): Map<string, number> {
  if (ctx.tints) return ctx.tints;
  const kept = tintsOf.get(ctx);
  if (kept) return kept;
  const current = monthOf(ctx.today);
  const months = monthRange(addMonths(current, -12), addMonths(current, -1)).filter((m) => isCompleteMonth(ctx, m));
  const wanted = new Set(months.map(monthIndex));
  const large = largePurchases(ctx);
  const everyday = (t: AnalysisTx) => getCategory(t.category).kind === "expense" && !large.has(t.id);
  const rows = (months.length
    ? spendRows(ctx, toDayRange({ from: `${months[0]}-01`, to: monthEnd(months[months.length - 1]!) })).filter((t) => wanted.has(t.month))
    : spendRows(ctx, toDayRange({ from: `${addMonths(current, -12)}-01`, to: ctx.today }))
  ).filter(everyday);
  const tints = new Map(categoryTotals(rows).filter((c) => c.cents > 0).slice(0, TINTED_CATEGORIES).map((c, i) => [c.category, i + 1]));
  tintsOf.set(ctx, tints);
  return tints;
}

/** The largest categories of the period and the sum of the others, which with the bars add up to the period's spending. */
export interface TopCategories {
  rows: TopCategory[];
  /** How many categories `otherCents` holds. */
  otherCount: number;
  otherCents: number;
  /** `otherCents` as a share of `totalCents`, 0 to 1. */
  otherShare: number;
  /** Every category's sum: the spending of the period. */
  totalCents: number;
}

/**
 * The `limit` largest categories with spending above zero, largest first, each with the same days of the period before.
 * The scale of the bars is the largest sum drawn, this period's or the earlier one's, so no mark falls off its bar.
 */
export function topCategories(categories: readonly (CategoryTotal & { comparedCents: number })[], comparable: boolean, lang: Language = DEFAULT_LANGUAGE, tints: ReadonlyMap<string, number> = new Map(), limit = TINTED_CATEGORIES): TopCategories {
  const top = categories.filter((c) => c.cents > 0).slice(0, limit);
  // compared: the whole of the category is on the accounts both periods have, so the bar and the mark are sums of the same accounts
  const compared = (c: (typeof top)[number]) => comparable && c.comparedCents === c.cents;
  const scale = Math.max(1, ...top.map((c) => Math.max(c.cents, compared(c) ? c.previousCents : 0)));
  const totalCents = categories.reduce((sum, c) => sum + c.cents, 0);
  const shareOf = (cents: number) => (totalCents > 0 ? Math.max(0, cents) / totalCents : 0);
  const rows = top.map((c): TopCategory => {
    // the page prints this name as it is, so it comes in the reader's language
    const base = { category: c.category, label: spendingLabel({ id: c.category, label: c.label }, lang), cents: c.cents, barShare: c.cents / scale, share: shareOf(c.cents), tint: tints.get(c.category) ?? null };
    if (!compared(c)) return { ...base, previousCents: null, changeCents: null, change: null, previousShare: null };
    const changeCents = c.cents - c.previousCents;
    const change = c.previousCents <= 0 ? "new" : Math.abs(changeCents) < SAME_UNDER_CENTS ? "same" : changeCents > 0 ? "more" : "less";
    return { ...base, previousCents: c.previousCents, changeCents, change, previousShare: Math.max(0, c.previousCents) / scale };
  });
  const otherCents = totalCents - top.reduce((sum, c) => sum + c.cents, 0);
  return { rows, otherCount: categories.length - top.length, otherCents, otherShare: shareOf(otherCents), totalCents };
}
