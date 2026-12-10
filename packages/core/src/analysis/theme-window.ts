/**
 * The window the themes (themes.ts) are summed over: the last twelve complete months, and the rows in them.
 *
 * - The window is complete months only, twelve at most. Every account with spending in it was in the data from its
 *   first day (`coverage`): an account's rows begin with its first row or the day its record gives, so a card
 *   connected five months ago makes it five months.
 *   And it is the newest run of months in which every account that pays has rows, so a card that stopped syncing is no
 *   spending that fell. Under three months there is no window.
 * - A large purchase (`largePurchases`) is in no theme: the window carries its ids for whoever sums the rows.
 *
 * See docs/MONEY_FLOWS.md, "Themes".
 */

import { dateIn, fromMonthIndex, monthEnd, monthIndex, monthOf } from "../dates.ts";
import { fuelPurchases, themeOf } from "../themes.ts";
import { MIN_COMPARE_MONTHS } from "../thresholds.ts";
import { type AnalysisContext, type AnalysisTx, spendRows } from "./context.ts";
import { coverage } from "./coverage.ts";
import { largePurchases } from "./large.ts";
import { toDayRange } from "./period.ts";
import { completeMonthsBefore } from "./usual.ts";

/** The months of the window at most. */
const YEAR = 12;

const at = (accountId: string, month: number) => `${accountId}|${month}`;

/** The rows of consecutive months, the first to the last. */
function rowsOf(ctx: AnalysisContext, months: readonly number[]): AnalysisTx[] {
  return spendRows(ctx, toDayRange({ from: dateIn(fromMonthIndex(months[0]!), 1), to: monthEnd(fromMonthIndex(months[months.length - 1]!)) }));
}

/** The accounts whose rows the sums count: one with spending or money back among `rows`. */
function counted(rows: readonly AnalysisTx[]): string[] {
  return [...new Set(rows.filter((t) => t.spend).map((t) => t.accountId))];
}

/**
 * The accounts whose month without a row is missing data: one with spending in half of `months` or more. A card used
 * now and then is none, and neither is an account with nothing in `months`, however much it paid before them.
 */
function payers(rows: readonly AnalysisTx[], months: readonly number[]): string[] {
  const paid = new Set(rows.filter((t) => t.spend > 0).map((t) => at(t.accountId, t.month)));
  return [...new Set(rows.map((t) => t.accountId))].filter((a) => months.filter((m) => paid.has(at(a, m))).length * 2 >= months.length);
}

/**
 * The newest three or more consecutive months that pass `covered`; none when no run is that long. `months` may skip a
 * month whose rows are missing (`completeMonthsBefore`), and a run ends there too.
 */
function newestRun(months: readonly number[], covered: (month: number) => boolean): readonly number[] {
  let end = months.length;
  while (end > 0) {
    while (end > 0 && !covered(months[end - 1]!)) end--;
    let start = end;
    while (start > 0 && covered(months[start - 1]!) && (start === end || months[start - 1]! === months[start]! - 1)) start--;
    if (end - start >= MIN_COMPARE_MONTHS) return months.slice(start, end);
    end = start;
  }
  return [];
}

/** What `themeWindow` works out. */
export interface ThemeWindow {
  /** The consecutive complete months of the window, 3 to 12, oldest first, as month indexes. */
  months: readonly number[];
  /** The rows of those months, from the 1st of the first to the end of the last. */
  rows: AnalysisTx[];
  /** The answer on cars that `themeOf` places the rows by: the fuel bought in the window stands in for it. */
  cars: Parameters<typeof themeOf>[2];
  /** The ids of the large purchases (`largePurchases`). */
  large: ReadonlySet<string>;
}

/**
 * The months, rows, cars and large purchases the themes are summed over; null when there is no window (under three
 * months that every account with spending covers from their first day and every paying account has rows in).
 */
export function themeWindow(ctx: AnalysisContext): ThemeWindow | null {
  const complete = completeMonthsBefore(ctx, monthOf(ctx.today), 2 * YEAR).map(monthIndex);
  const latest = complete.slice(-YEAR);
  if (latest.length < MIN_COMPARE_MONTHS) return null;
  const latestRows = rowsOf(ctx, latest);
  const { covers, began } = coverage(ctx);
  // an account with spending in these months narrows them to the ones it was in the data for from the 1st
  const spending = counted(latestRows);
  const whole = latest.filter((m) => spending.every((a) => covers(a, m)));
  if (whole.length < MIN_COMPARE_MONTHS) return null;
  const paying = payers(latestRows.filter((t) => t.month >= whole[0]!), whole);
  const seen = new Set(latestRows.map((t) => at(t.accountId, t.month)));
  // A month a paying account has no row of any kind in is missing data, not a month without spending. A month before
  // its first row is none: `covers` has said whether the account was in the data then.
  const months = newestRun(whole, (m) => paying.every((a) => m < began(a) || seen.has(at(a, m))));
  const n = months.length;
  if (!n) return null;
  const rows = latestRows.filter((t) => t.month >= months[0]! && t.month <= months[n - 1]!);
  // The household is not asked how many cars it has, so the fuel it bought in the window stands in for the answer.
  const cars = { answer: null, purchases: fuelPurchases(rows) };
  return { months, rows, cars, large: largePurchases(ctx) };
}
