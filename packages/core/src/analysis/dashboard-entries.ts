// Decision: which entries account for the selected figure of the month.
import { getCategory } from "../categories.ts";
import { spendingLabel } from "../category-names.ts";
import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { flowSpendOf, flowSpendSelect, incomeCentsOf, incomeSelect, spendOf, spendSelect, sumOf } from "./counted.ts";
import type { AnalysisContext } from "./context.ts";
import { type DateRange, toDayRange } from "./period.ts";

export type DashboardFigure = "income" | "spend" | "categories";

export interface DashboardEntries {
  totalCents: number;
  rows: { date: string; name: string; label: string; cents: number }[];
}

/**
 * Use the same select as the figure. The transaction list shows bank rows:
 * one of those can contribute several parts, only its unexplained share or
 * nothing. For spending a refund appears with a minus.
 */
export function dashboardEntries(ctx: AnalysisContext, range: DateRange, figure: DashboardFigure, category?: string, lang: Language = DEFAULT_LANGUAGE): DashboardEntries {
  const span = toDayRange(range);
  const picked = figure === "income" ? incomeSelect(ctx, span) : figure === "spend" ? flowSpendSelect(ctx, span) : spendSelect(ctx, span);
  const rows = figure === "categories" && category !== undefined ? picked.counted.filter((t) => t.category === category) : picked.counted;
  const amount = figure === "income" ? incomeCentsOf : figure === "spend" ? flowSpendOf : spendOf;
  return {
    totalCents: sumOf(rows, amount),
    rows: rows.map((row) => ({
      date: row.bookingDate, name: row.merchant, label: spendingLabel(getCategory(row.category), lang), cents: amount(row),
    })).reverse(),
  };
}
