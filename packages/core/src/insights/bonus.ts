// Decision: what the shops' bonus paid out in the period and in which months, so a month with a large payout is not read as pay
import { type AnalysisContext, inDays } from "../analysis/context.ts";
import { type DateRange, toDayRange } from "../analysis/period.ts";
import { monthOf, monthRange } from "../dates.ts";

export interface BonusPaymentsReport {
  /** Every month of the range, oldest first, with its payments largest first (a bar stacks them) and their sum. */
  months: { month: string; paymentsCents: number[]; totalCents: number }[];
  totalCents: number;
  count: number;
}

/** The money in that the categoriser put under Bonukset (the co-ops' bonus, by payer), booked in the range. */
export function bonusPaymentsReport(ctx: AnalysisContext, range: DateRange): BonusPaymentsReport {
  const rows = inDays(ctx, toDayRange(range)).filter((t) => t.category === "bonus" && t.amountCents > 0);
  const months = monthRange(monthOf(range.from), monthOf(range.to)).map((month) => {
    const paymentsCents = rows.filter((t) => monthOf(t.bookingDate) === month).map((t) => t.amountCents).sort((a, b) => b - a);
    return { month, paymentsCents, totalCents: paymentsCents.reduce((sum, c) => sum + c, 0) };
  });
  return { months, totalCents: rows.reduce((sum, t) => sum + t.amountCents, 0), count: rows.length };
}
