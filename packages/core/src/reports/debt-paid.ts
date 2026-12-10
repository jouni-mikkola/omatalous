// Decision: which lender takes how much each month, and how much of it is the instalment and how much the household chose to pay on top
import type { AnalysisContext, AnalysisTx } from "../analysis/context.ts";
import { addMonths, daysBetween, monthOf, monthRange } from "../dates.ts";
import { LENDER_ACTIVE_DAYS, LOAN_CATEGORIES } from "../lender-runs.ts";
import { baseInstalment } from "../loan-base.ts";
import { withoutSwedishTwin } from "../wording-lenders.ts";

/** The months the picture holds: the month in progress and the eleven before it. */
const MONTHS = 12;

/** What one lender was paid in each month of the picture. */
interface PaidLender {
  name: string;
  /** No payment in the last `LENDER_ACTIVE_DAYS` days: the lender's bars stop. */
  ended: boolean;
  /** The base instalment as it is paid today (`baseInstalment`), null when the rows show none. */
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
 */
export interface DebtPaid {
  months: string[];
  lenders: PaidLender[];
  totalCents: number;
}

const paidRow = (t: AnalysisTx): boolean => t.spend > 0 && !t.isTransfer && LOAN_CATEGORIES.has(t.category);

export function debtPaid(ctx: Pick<AnalysisContext, "txs" | "today">): DebtPaid {
  const last = monthOf(ctx.today);
  const months = monthRange(addMonths(last, 1 - MONTHS), last);
  const byLender = new Map<string, AnalysisTx[]>();
  for (const t of ctx.txs) {
    if (t.bookingDate > ctx.today || !paidRow(t)) continue;
    const name = withoutSwedishTwin(t.merchant);
    byLender.set(name, [...(byLender.get(name) ?? []), t]);
  }
  const lenders: PaidLender[] = [];
  for (const [name, rows] of byLender) {
    // the base is read from every payment the rows hold, so a lender's first months in the picture are split too
    const base = baseInstalment(rows.map((t) => ({ date: t.bookingDate, cents: t.spend })));
    const byMonth = new Map(base.months.map((m) => [m.month, m]));
    const baseCents = months.map((m) => byMonth.get(m)?.baseCents ?? 0);
    const extraCents = months.map((m) => byMonth.get(m)?.extraCents ?? 0);
    const cents = [...baseCents, ...extraCents].reduce((sum, c) => sum + c, 0);
    if (cents === 0) continue;
    const newest = rows.reduce((a, t) => (t.bookingDate > a ? t.bookingDate : a), rows[0]!.bookingDate);
    lenders.push({ name, ended: daysBetween(newest, ctx.today) > LENDER_ACTIVE_DAYS, baseNowCents: base.cents, baseCents, extraCents, cents });
  }
  lenders.sort((a, b) => b.cents - a.cents || (a.name < b.name ? -1 : 1));
  return { months, lenders, totalCents: lenders.reduce((sum, l) => sum + l.cents, 0) };
}
