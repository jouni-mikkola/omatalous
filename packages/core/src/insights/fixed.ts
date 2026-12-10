// Decision: which payees are paid every month, what each asks now and has asked, and which went on charging after the household stopped it
import { cancelledCharges, marksBySubject } from "../analysis/subscription-alerts.ts";
import { chargesSinceMarks, markedDay } from "../analysis/cancelled-segments.ts";
import type { AnalysisContext } from "../analysis/context.ts";
import { monthlyRun, payeeRows } from "../analysis/merchant.ts";
import type { DateRange } from "../analysis/period.ts";
import { addMonths, monthIndex, monthOf, monthRange } from "../dates.ts";
import { MONTHLY_PAYEE_MONTHS } from "../thresholds.ts";
import type { IsoDate, UserInputs } from "../types.ts";

interface FixedPayee {
  name: string;
  /** Paid once a month up to the end of the range (`monthlyRun`), the same payees as the Vuosi card. False for a payee whose monthly run ended before the month before the range's end. */
  active: boolean;
  /** One entry per month of the report: whether the payee was paid in it. */
  paid: boolean[];
  /** The first day of the run and its last charge. */
  start: IsoDate;
  last: IsoDate;
  /** The price now: the last charge of the run. */
  nowCents: number;
  /** Every price of the run, oldest first, each with the day it was first charged. */
  steps: { date: IsoDate; cents: number }[];
  /** The price now less the price before it, set when the price rose at its last step after holding for months; a bill that differs every month has none. */
  riseCents: number | null;
  /** The charges after a Lopetettu mark that did not stop them: the day of the mark, how many charges and their sum. Null when none. */
  afterStop: { since: IsoDate; count: number; cents: number } | null;
}

export interface FixedPaymentsReport {
  /** The months of the range, oldest first: the columns of every payee's `paid`. */
  months: string[];
  /** Payees paid every month now, the largest price first, then those that have stopped, the latest last charge first. */
  payees: FixedPayee[];
  activeCount: number;
}

/**
 * The payees paid once a month at the range's end, as `yearFacts` finds them (`monthlyRun`, consumption only), plus the ones
 * whose run ended inside the range and that the app reads as a subscription or bill: a run is judged at the payee's own last charge. A marked payee that was charged after
 * the mark carries those charges (`cancelledCharges`, the warning's own definition).
 */
export function fixedPaymentsReport(ctx: AnalysisContext, range: DateRange, inputs: UserInputs): FixedPaymentsReport {
  const months = monthRange(monthOf(range.from), monthOf(range.to));
  const stillCharging = new Map(
    cancelledCharges(chargesSinceMarks(ctx, inputs.marks, ctx.today), marksBySubject(inputs.marks), ctx.recurring).map((c) => [c.merchant, c] as const),
  );
  const billPayees = new Set(ctx.recurring.filter((s) => s.kind === "subscription" || s.kind === "bill").map((s) => s.merchant));
  const payees: FixedPayee[] = [];
  // the whole history up to the range's end, so a run's start and price steps are not cut at the dots' first month
  for (const [name, rows] of payeeRows(ctx, { from: "1970-01-01", to: range.to }, (t) => t.flows.consumption)) {
    const bought = rows.filter((r) => r.cents > 0);
    const lastRow = bought.at(-1);
    if (!lastRow || lastRow.date < range.from) continue;
    const stopped = monthOf(lastRow.date) < addMonths(monthOf(range.to), -1);
    // a payee that stopped is named only when the app also reads it as a subscription or a bill, so a person paid for some months is not
    if (stopped && !billPayees.has(name)) continue;
    const run = monthlyRun(rows, stopped ? lastRow.date : range.to);
    if (!run) continue;
    const steps = run.steps;
    const before = steps.at(-2);
    const now = steps.at(-1)!;
    const charged = stillCharging.get(name);
    const paidMonths = new Set(bought.map((r) => monthOf(r.date)));
    payees.push({
      name,
      active: !stopped,
      paid: months.map((m) => paidMonths.has(m)),
      start: steps[0]!.date,
      last: lastRow.date,
      nowCents: now.cents,
      steps,
      riseCents: before && now.cents > before.cents && monthIndex(monthOf(now.date)) - monthIndex(monthOf(before.date)) >= MONTHLY_PAYEE_MONTHS ? now.cents - before.cents : null,
      afterStop: charged ? { since: markedDay(charged.mark), count: charged.charges.length, cents: charged.charges.reduce((sum, t) => sum - t.amountCents - t.refunded, 0) } : null,
    });
  }
  payees.sort((a, b) => Number(b.active) - Number(a.active) || (a.active ? b.nowCents - a.nowCents : a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || a.name.localeCompare(b.name));
  return { months, payees, activeCount: payees.filter((p) => p.active).length };
}
