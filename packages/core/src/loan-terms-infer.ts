/**
 * The terms a loan's payment rows tell, so its form starts from them: the latest payment, the due date it was for, the
 * interval, and the way of paying back, with the review cycle of the reference rate where the payments show one.
 * Decision: the household types only what the bank's rows cannot tell.
 *
 * The rows of an annuity on a reference rate hold one payment between reviews and step at each review, every 3, 6 or 12
 * months. One step tells no cycle (a fixed loan's payment may change once), so a cycle needs two steps at least, and two
 * steps in one month (an extra payment and the usual one after it) count as one. A payment that differs for one month
 * and comes back is an extra payment, no step. A change of the loan's terms (more drawn, a new plan) leaves a payment or
 * two of its own before the reviews go on, so the reviews are read from the newest rows back, as far as each payment
 * before a step was held for two payments at least (`reviewRun`). An equal principal loan's payment falls
 * a little at nearly every payment, as its interest follows the balance.
 * A fixed instalment holds the same payment for more than a year. A bank that moves a payment off a weekend still pays
 * most of them on the due day, so the day most rows fall on is the due day.
 */
import { addMonthsToDate, dateIn, daysBetween, fromMonthIndex, monthIndex, monthOf } from "./dates.ts";
import type { IsoDate, Loan, LoanReference } from "./types.ts";

/** One payment of a loan's series: its day and the bank's whole charge, above zero. */
interface LoanPaymentRow {
  date: IsoDate;
  cents: number;
}

export interface InferredLoanTerms {
  /** The latest payment. */
  paymentCents: number;
  /** The due date the latest payment was for: the due day in its month, or in the month beside it when that is nearer. */
  dueDate: IsoDate;
  /** Months between the payments, null when the rows keep no one interval. */
  intervalMonths: number | null;
  /** Null when the rows do not tell it. A card or a credit line has none, which the form decides by the kind. */
  repayment: Exclude<Loan["repayment"], "bullet"> | null;
  /** The euribor whose review cycle the payments step at, null when they show none. */
  reference: Exclude<LoanReference, "fixed"> | null;
  /** The first review after the latest payment, counted from the due date of the latest step. */
  nextReview: IsoDate | null;
}

/** Rows a way of paying back is told from: two changes at least. */
const MIN_ROWS = 3;
/** A change of the payment is a step when it is above the larger of 1 EUR and this part of the payment. */
const STEP_MIN_CENTS = 100;
const STEP_PER_MILLE = 2.5;
/** An equal principal loan's payment falls at this share of its changes at least. */
const FALLING_SHARE = 0.75;
/** A payment held this many months with no step is a fixed instalment. */
const FIXED_MONTHS = 12;
/** Steps whose spacing tells a review cycle: one step alone may be a fixed loan changed once. */
const MIN_STEPS = 2;
const CYCLES = [[12, "euribor_12"], [6, "euribor_6"], [3, "euribor_3"]] as const;

/** The day of the month most rows fall on, the earliest of a tie: a moved payment falls after its due day. */
function dueDayOf(rows: readonly LoanPaymentRow[]): number {
  const counts = new Map<number, number>();
  for (const r of rows) {
    const day = Number(r.date.slice(8, 10));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
}

/** The due date nearest to a payment's day: the due day in the payment's month or in the month before or after it. */
function dueDateOf(date: IsoDate, dueDay: number): IsoDate {
  const month = monthIndex(monthOf(date));
  const near = [month - 1, month, month + 1].map((m) => dateIn(fromMonthIndex(m), dueDay));
  return near.sort((a, b) => Math.abs(daysBetween(date, a)) - Math.abs(daysBetween(date, b)) || (a < b ? -1 : 1))[0]!;
}

/** The upper of the two middle values for an even count, so a gap stays a whole number of days (`stats.median` takes the mean of the two). */
const upperMedian = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

/**
 * The review cycle the steps fit, by the months of their due dates: a cycle every step month is a whole number of
 * cycles apart in, with the fewest reviews inside the rows' months that moved nothing, the longer cycle of a tie (a
 * review may leave the payment as it was when the fixing did not move). Null when no cycle fits.
 */
function cycleOf(steps: readonly number[], first: number, last: number): (typeof CYCLES)[number] | null {
  let best: { cycle: (typeof CYCLES)[number]; silent: number } | null = null;
  for (const cycle of CYCLES) {
    const months = cycle[0];
    if (steps.some((m) => (m - steps[0]!) % months !== 0)) continue;
    let silent = 0;
    for (let m = steps[0]! - months * Math.floor((steps[0]! - first) / months); m <= last; m += months) if (m > first && !steps.includes(m)) silent++;
    if (best === null || silent < best.silent) best = { cycle, silent };
  }
  return best?.cycle ?? null;
}

const isStep = (from: number, to: number): boolean => Math.abs(to - from) > Math.max(STEP_MIN_CENTS, (from * STEP_PER_MILLE) / 1000);

/** The payments with a one-month change taken out: a payment that steps away from the one before it and whose next is back at that. */
function withoutExtras(cents: readonly number[]): number[] {
  const level = [...cents];
  for (let i = 1; i < level.length - 1; i++) if (isStep(level[i - 1]!, level[i]!) && !isStep(level[i - 1]!, level[i + 1]!)) level[i] = level[i - 1]!;
  return level;
}

/** The payments one review held: the payment, how many rows paid it and the due date of the first. */
export interface ReviewPlateau {
  cents: number;
  count: number;
  firstDue: IsoDate;
}

/** The newest reviews of a reference rate the payments show: the cycle, and each held payment from the one before the first review on, oldest first. */
export interface ReviewRun {
  reference: Exclude<LoanReference, "fixed">;
  cycleMonths: number;
  plateaus: ReviewPlateau[];
}

const byDate = (a: LoanPaymentRow, b: LoanPaymentRow): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * The review steps at the end of the rows: from the newest step back while the payment before each step was held for
 * two rows at least, or begins the rows. Null when fewer than two such steps are left or they keep no cycle.
 */
function reviewRun(sorted: readonly LoanPaymentRow[], dues: readonly IsoDate[], months: readonly number[]): ReviewRun | null {
  const level = withoutExtras(sorted.map((r) => r.cents));
  const steps = level.flatMap((c, i) => (i > 0 && isStep(level[i - 1]!, c) ? [i] : []));
  let from = steps.length;
  while (from > 0) {
    const start = from > 1 ? steps[from - 2]! : 0;
    if (start > 0 && steps[from - 1]! - start < 2) break;
    from--;
  }
  // the payment before the oldest step kept: it begins where the step before it was, or at the first row
  const first = from > 0 ? steps[from - 1]! : 0;
  const kept = steps.slice(from);
  // steps 0 months apart are one change of the month, not two reviews
  const stepMonths = kept.map((i) => months[i]!).filter((m, j, all) => j === 0 || m !== all[j - 1]);
  if (stepMonths.length < MIN_STEPS) return null;
  const cycle = cycleOf(stepMonths, months[first]!, months.at(-1)!);
  if (cycle === null) return null;
  const starts = [first, ...kept];
  const plateaus = starts.map((at, k) => ({ cents: level[at]!, count: (starts[k + 1] ?? level.length) - at, firstDue: dues[at]! }));
  return { reference: cycle[1], cycleMonths: cycle[0], plateaus };
}

/** The review run of one loan's payment rows (`ReviewRun`), oldest or newest first. Null when the rows show no review cycle. */
export function loanReviewRun(rows: readonly LoanPaymentRow[]): ReviewRun | null {
  if (rows.length < MIN_ROWS) return null;
  const sorted = [...rows].sort(byDate);
  const dueDay = dueDayOf(sorted);
  const dues = sorted.map((r) => dueDateOf(r.date, dueDay));
  return reviewRun(sorted, dues, dues.map((d) => monthIndex(monthOf(d))));
}

/** The terms the payment rows of one loan tell, oldest or newest first. Null without a row. */
export function inferLoanTerms(rows: readonly LoanPaymentRow[]): InferredLoanTerms | null {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort(byDate);
  const latest = sorted.at(-1)!;
  const dueDay = dueDayOf(sorted);
  const dues = sorted.map((r) => dueDateOf(r.date, dueDay));
  const months = dues.map((d) => monthIndex(monthOf(d)));
  const gaps = months.slice(1).map((m, i) => m - months[i]!);
  const interval = gaps.length > 0 ? upperMedian(gaps) : null;
  const terms: InferredLoanTerms = {
    paymentCents: latest.cents,
    dueDate: dues.at(-1)!,
    intervalMonths: interval !== null && interval >= 1 && interval <= 12 ? interval : null,
    repayment: null,
    reference: null,
    nextReview: null,
  };
  if (sorted.length < MIN_ROWS) return terms;
  const changes = sorted.slice(1).map((r, i) => r.cents - sorted[i]!.cents);
  if (changes.filter((c) => c < 0).length >= FALLING_SHARE * changes.length) return { ...terms, repayment: "equal_principal" };
  if (!sorted.some((r, i) => i > 0 && isStep(sorted[i - 1]!.cents, r.cents))) return months.at(-1)! - months[0]! >= FIXED_MONTHS ? { ...terms, repayment: "fixed_instalment" } : terms;
  const run = reviewRun(sorted, dues, months);
  if (run === null) return terms;
  const lastStep = run.plateaus.at(-1)!.firstDue;
  let next = lastStep;
  for (let k = 1; next <= latest.date; k++) next = addMonthsToDate(lastStep, k * run.cycleMonths);
  return { ...terms, repayment: "annuity", reference: run.reference, nextReview: next };
}
