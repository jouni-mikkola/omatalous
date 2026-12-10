/**
 * What a loan nobody saved may owe, read from its payments and the published fixings of its reference rate.
 * Decision: is the range near enough to what the lender says for the household to see its debts before it types a balance?
 *
 * An annuity on a reference rate has its payment set again at each review, from what it owes, its rate and the payments
 * left. The rows show the payment each review set (`loanReviewRun`) and the fixings show how far the reference rate
 * moved between them, so the balance, the margin and the payments left that would have set those payments can be looked
 * for. The rows do not tell the day of the month the lender reads the fixing, so each day of the weeks before a step is
 * tried. Every balance whose payments come within `FIT_PER_MILLE` of the ones paid is kept, and the answer is the range
 * of them, never one figure.
 *
 * Three unknowns fit any three payments, so nothing is said of fewer than four held payments (three reviews), and
 * nothing when the range is wider than `MAX_SPREAD`: a range that wide tells the household nothing. The estimate is
 * shown beside the loan and never added to a total.
 */
import { addDays, addMonthsToDate } from "./dates.ts";
import { loanReviewRun } from "./loan-terms-infer.ts";
import type { Fixings, IsoDate, RatePath } from "./types.ts";

/** The range a loan's balance is in after its latest payment, in cents, each end rounded outward to a thousand euros. */
export interface LoanBalanceEstimate {
  lowCents: number;
  highCents: number;
}

/** Held payments a range is told from: one more than the unknowns. */
const MIN_PLATEAUS = 4;
/** The newest held payments read: older ones are further from what is owed now. */
const MAX_PLATEAUS = 6;
/** Days before a step's due date the lender may have read the fixing. */
const MAX_DAYS_BEFORE = 45;
/** The margins tried, in hundredths of a percent. */
const MARGIN_MAX_BP = 300;
const MARGIN_STEP_BP = 10;
/** The payments left that are tried, in months: up to 40 years. */
const LEFT_MAX = 480;
const LEFT_STEP = 12;
/** A fit pays each held payment within this part of it. */
const FIT_PER_MILLE = 1;
/** The widest range told: its upper end over its lower. */
const MAX_SPREAD = 1.5;
const ROUND_CENTS = 100_000;

/** The fixing in force on a day as a fraction, null before the path begins. */
function fixingOn(path: RatePath, day: IsoDate): number | null {
  let milli: number | null = null;
  for (const [from, rate] of path) {
    if (from > day) break;
    milli = rate;
  }
  return milli === null ? null : milli / 100_000;
}

/** The range of balances the payments of one loan fit, null when the rows or the fixings tell none. */
export function estimateLoanBalance(rows: readonly { date: IsoDate; cents: number }[], fixings: Fixings | undefined): LoanBalanceEstimate | null {
  const run = loanReviewRun(rows);
  if (run === null || run.plateaus.length < MIN_PLATEAUS) return null;
  const path = fixings?.[run.reference];
  if (!path?.length) return null;
  const plateaus = run.plateaus.slice(-MAX_PLATEAUS);
  const paid = plateaus.reduce((sum, p) => sum + p.count, 0);
  const months = run.cycleMonths;
  let low = Infinity;
  let high = 0;
  // a fixing holds over a weekend, so days beside each other often read the same ones
  const tried = new Set<string>();
  for (let before = 0; before <= MAX_DAYS_BEFORE; before++) {
    // the first held payment was set one cycle before the first step
    const days = plateaus.map((p, k) => (k === 0 ? addMonthsToDate(addDays(plateaus[1]!.firstDue, -before), -months) : addDays(p.firstDue, -before)));
    const reference = days.map((day) => fixingOn(path, day));
    if (reference.some((r) => r === null) || tried.has(reference.join())) continue;
    tried.add(reference.join());
    for (let marginBp = 0; marginBp <= MARGIN_MAX_BP; marginBp += MARGIN_STEP_BP) {
      const monthly = reference.map((r) => Math.max(0, r! + marginBp / 10_000) / 12);
      for (let left = Math.ceil((paid + 1) / LEFT_STEP) * LEFT_STEP; left <= LEFT_MAX; left += LEFT_STEP) {
        // the payments of a balance of 1 before the first held payment, and what is left of it after the newest
        let balance = 1;
        let remaining = left;
        let scale = 0;
        const unit: number[] = [];
        for (let k = 0; k < plateaus.length; k++) {
          const i = monthly[k]!;
          const growth = (1 + i) ** plateaus[k]!.count;
          const payment = i === 0 ? balance / remaining : (balance * i) / (1 - (1 + i) ** -remaining);
          unit.push(payment);
          scale += plateaus[k]!.cents / payment;
          balance = i === 0 ? balance - payment * plateaus[k]!.count : balance * growth - (payment * (growth - 1)) / i;
          remaining -= plateaus[k]!.count;
        }
        const first = scale / plateaus.length;
        if (plateaus.some((p, k) => Math.abs(first * unit[k]! - p.cents) * 1000 > FIT_PER_MILLE * p.cents)) continue;
        const now = first * balance;
        if (now < low) low = now;
        if (now > high) high = now;
      }
    }
  }
  if (high === 0 || high > low * MAX_SPREAD) return null;
  return { lowCents: Math.floor(low / ROUND_CENTS) * ROUND_CENTS, highCents: Math.ceil(high / ROUND_CENTS) * ROUND_CENTS };
}
