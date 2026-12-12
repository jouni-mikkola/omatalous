/**
 * The interest a loan's plan carried in a window that has passed. Decision: the household sees what a loan has cost it
 * this year and over the last twelve months, and so whether to pay it faster or move it. The bank's rows split no
 * payment into its interest, so this is the plan's own interest (`loans.ts` counts the year to come the same way) and
 * it begins no earlier than the loan's balance date, which the figure says.
 */
import { figureOf, partly, type Debt } from "./debt-part.ts";
import { planOf } from "./loan-plan.ts";
import { payments } from "./loan-schedule.ts";
import type { LoanFigure } from "./loans.ts";
import type { IsoDate } from "./types.ts";

/** The interest of a window, and the day it is counted from. */
export type InterestPaid = LoanFigure & { from: IsoDate };

/** The interest of the payments due after `since` up to and including `day`, from the balance date at the earliest. */
export function loanInterestPaid(loan: Debt, day: IsoDate, since: IsoDate): InterestPaid {
  const cut = partly(loan);
  if (cut) return figureOf(loanInterestPaid(cut.whole, day, since), cut.part);
  const from = since < loan.balanceDate ? loan.balanceDate : since;
  if (day < loan.balanceDate) return { cents: null, unknown: "before_balance_date", from };
  if (loan.rateBp === null) return { cents: null, unknown: "rate", from };
  const plan = planOf(loan);
  if ("missing" in plan) return { cents: null, unknown: plan.missing ?? "repayment", from };
  let cents = 0;
  for (const p of payments(loan, plan)) {
    if (p.date > day) break;
    if (p.date <= from) continue;
    if (p.interestCents === null) return { cents: null, unknown: "rate", from };
    cents += p.interestCents;
  }
  return { cents, unknown: null, from };
}
