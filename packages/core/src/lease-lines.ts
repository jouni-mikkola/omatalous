/**
 * Decision: which leases the household pays, and until when, listed beside its loans with no debt and no balance.
 * A lease is a monthly series of category `leasing`, found by the rule and not by the lessor's name.
 */
import type { AnalysisContext } from "./analysis/context.ts";
import { cancelledSubjects, isCancelled } from "./commitments.ts";
import { addMonths, monthOf } from "./dates.ts";
import { loanChargeEnds } from "./loan-charge-ends.ts";
import type { IsoDate, UserInputs } from "./types.ts";

/** How long after its last charge an ended lease is still listed. */
const ENDED_LEASE_MONTHS = 12;

export interface LeaseLine {
  payee: string;
  monthlyCents: number;
  /** The last month of its charges, `YYYY-MM`: the end month the household told, else the month of the last charge of a lease that has ended. Null while it runs on. */
  endMonth: string | null;
}

/** The monthly `leasing` series that charge now or ended within the last year, running ones first. */
export function leaseLines(ctx: AnalysisContext, inputs: UserInputs, today: IsoDate): LeaseLine[] {
  const cancelled = cancelledSubjects(inputs, today);
  const told = loanChargeEnds(ctx, inputs, today, today);
  const oldest = addMonths(monthOf(today), -ENDED_LEASE_MONTHS);
  const lines = ctx.recurring.flatMap((s) => {
    if (s.category !== "leasing" || s.cadence !== "monthly" || s.typicalAmountCents <= 0 || isCancelled(cancelled, s)) return [];
    if (!s.active && monthOf(s.lastDate) < oldest) return [];
    const end = told.get(s.id);
    const endMonth = end !== undefined ? monthOf(end) : s.active ? null : monthOf(s.lastDate);
    return [{ ended: !s.active, line: { payee: s.merchant, monthlyCents: s.typicalAmountCents, endMonth } }];
  });
  return lines.sort((a, b) => Number(a.ended) - Number(b.ended) || a.line.payee.localeCompare(b.line.payee)).map((l) => l.line);
}
