// Decision: which lender takes how much each month, and how much of it is the instalment and how much the household chose to pay on top
import { billCents } from "../account-use.ts";
import type { AnalysisContext, AnalysisTx } from "./context.ts";
import { addMonths, daysBetween, monthOf, monthRange } from "../dates.ts";
import { LENDER_ACTIVE_DAYS, LOAN_CATEGORIES } from "../lender-runs.ts";
import { baseInstalment } from "../loan-base.ts";
import { divRound } from "../loan-plan.ts";
import { DEBT_PAID_MONTHS } from "../thresholds.ts";
import { withoutSwedishTwin } from "../wording-lenders.ts";

/** What one lender was paid in each month of the picture. */
interface PaidLender {
  name: string;
  /** No payment in the last `LENDER_ACTIVE_DAYS` days: the lender's bars stop. */
  ended: boolean;
  /** The base instalment as it is paid today (`baseInstalment`), whole as the bank charges it, null when the rows show none. */
  baseNowCents: number | null;
  /** The base part of each month, in the order of `months`. With no base a month's whole sum is here. */
  baseCents: number[];
  /** What each month paid above its base. */
  extraCents: number[];
  /** The lender's sum over the months. */
  cents: number;
}

/**
 * The payments on loans of the last twelve months by lender: the rows of the loans categories (`LOAN_CATEGORIES`), as
 * the categories count them (`spend`, the viewer's part), so the total is the sum of those categories in the same
 * months. A card's bill is no loan payment and is not here. The lenders add up to `totalCents`, the largest first.
 * The base is read from the bank's whole rows, and where the view counts a part of a month's payments (a joint
 * account) the month's base is that same share of it.
 */
export interface DebtPaid {
  months: string[];
  lenders: PaidLender[];
  totalCents: number;
}

const paidRow = (t: AnalysisTx): boolean => t.spend > 0 && !t.isTransfer && LOAN_CATEGORIES.has(t.category);

export function debtPaid(ctx: Pick<AnalysisContext, "txs" | "today">): DebtPaid {
  const last = monthOf(ctx.today);
  const months = monthRange(addMonths(last, 1 - DEBT_PAID_MONTHS), last);
  const byLender = new Map<string, AnalysisTx[]>();
  for (const t of ctx.txs) {
    if (t.bookingDate > ctx.today || !paidRow(t)) continue;
    const name = withoutSwedishTwin(t.merchant);
    byLender.set(name, [...(byLender.get(name) ?? []), t]);
  }
  const lenders: PaidLender[] = [];
  for (const [name, rows] of byLender) {
    // the base is read from every payment the rows hold, so a lender's first months in the picture are split too
    const base = baseInstalment(rows.map((t) => ({ date: t.bookingDate, cents: -billCents(t) })));
    const byMonth = new Map(base.months.map((m) => [m.month, m]));
    const counted = new Map<string, number>();
    for (const t of rows) counted.set(monthOf(t.bookingDate), (counted.get(monthOf(t.bookingDate)) ?? 0) + t.spend);
    const baseCents = months.map((m) => {
      const whole = byMonth.get(m);
      const cents = counted.get(m) ?? 0;
      if (!whole) return cents;
      const paid = whole.baseCents + whole.extraCents;
      return paid === cents ? whole.baseCents : Math.min(cents, divRound(whole.baseCents * cents, paid));
    });
    const extraCents = months.map((m, i) => (counted.get(m) ?? 0) - baseCents[i]!);
    const cents = [...baseCents, ...extraCents].reduce((sum, c) => sum + c, 0);
    if (cents === 0) continue;
    const newest = rows.reduce((a, t) => (t.bookingDate > a ? t.bookingDate : a), rows[0]!.bookingDate);
    lenders.push({ name, ended: daysBetween(newest, ctx.today) > LENDER_ACTIVE_DAYS, baseNowCents: base.cents, baseCents, extraCents, cents });
  }
  lenders.sort((a, b) => b.cents - a.cents || (a.name < b.name ? -1 : 1));
  return { months, lenders, totalCents: lenders.reduce((sum, l) => sum + l.cents, 0) };
}
