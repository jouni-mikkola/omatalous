/**
 * Payments to a lender that recurring.ts found no monthly series in, read as monthly series of their own
 * (`lenderInstalments`, which loan-detect.ts proposes as loans). Rows are read through lender-runs.ts.
 */
import { billCents } from "./account-use.ts";
import { type AnalysisContext, type AnalysisTx, standingOf } from "./analysis/context.ts";
import { daysBetween, monthIndex, monthOf } from "./dates.ts";
import { LENDER_ACTIVE_DAYS, LOAN_CATEGORIES, MIN_LOAN_PAYMENT_CENTS, ofService, planRuns } from "./lender-runs.ts";
import type { RecurringSeries } from "./recurring.ts";
import { STEADY_BAND, steadyBy } from "./returns.ts";
import { parseSeriesId, seriesId } from "./series-id.ts";
import type { IsoDate } from "./types.ts";

/** A loan's payments are told from a few separate invoices by this many charges. */
export const MIN_LOAN_CHARGES = 3;

const lenderRowsOf = new WeakMap<readonly AnalysisTx[], readonly { t: AnalysisTx; service: boolean }[]>();

/**
 * The rows `lenderInstalments` can read, whatever the day and the series: money out of a loan's size, not a transfer, to
 * an instalment service or in a loan's category, in the order of `txs`. Kept per row list, since the fixed costs ask for
 * the instalments of every month of a year and the words of a row are folded only once that way.
 */
function lenderRows(txs: readonly AnalysisTx[]): readonly { t: AnalysisTx; service: boolean }[] {
  let rows = lenderRowsOf.get(txs);
  if (!rows) {
    rows = txs.flatMap((t) => {
      if (t.amountCents >= 0 || t.isTransfer || -billCents(t) < MIN_LOAN_PAYMENT_CENTS) return [];
      const service = ofService(t);
      return service || LOAN_CATEGORIES.has(t.category) ? [{ t, service }] : [];
    });
    lenderRowsOf.set(txs, rows);
  }
  return rows;
}

/** A lender's payment run counts as monthly when most of the months it spans had one: a month may go by when the next one pays twice. */
const LENDER_MONTH_SHARE = 0.75;

/**
 * Payments to a lender that recurring.ts found no monthly series in: money out in a loan's category, on one account
 * to one payee, of about one sum (`steadyBy`) in three or more months, in most of the months they span and seldom twice
 * in a month. The day of the month moves too much for a cadence (paid on the 2nd one month and the 27th the next),
 * but a loan it is, paid each month. Each run is told as a monthly bill whose cost is its usual payment, so the
 * proposals, the fixed costs and the debts read it as they read any monthly series. Rows of a monthly series are
 * never in one, so nothing counts twice; the rows of an everyday habit series may be, and a habit is no fixed cost.
 * `recurring` and `today` read the series as they were on an earlier day (`recurringAt`).
 */
export function lenderInstalments(ctx: Pick<AnalysisContext, "txs" | "recurring" | "standing" | "today">, recurring: readonly RecurringSeries[] = ctx.recurring, today: IsoDate = ctx.today): RecurringSeries[] {
  const held = new Set(recurring.filter((s) => s.kind !== "habit").flatMap((s) => s.transactionIds));
  const groups = new Map<string, AnalysisTx[]>();
  const plans = new Map<string, AnalysisTx[]>();
  for (const { t, service } of lenderRows(standingOf(ctx).txs)) {
    if (t.bookingDate > today || held.has(t.id)) continue;
    // an instalment service's payments are read as plans below, in any category
    if (service) {
      const key = seriesId({ direction: "out", accountId: t.accountId, merchant: t.merchant, product: null });
      plans.set(key, [...(plans.get(key) ?? []), t]);
      continue;
    }
    const key = seriesId({ direction: "out", accountId: t.accountId, merchant: t.merchant, product: null });
    const group = groups.get(key);
    if (group) group.push(t);
    else groups.set(key, [t]);
  }
  const out: RecurringSeries[] = [];
  const asSeries = (key: string, steady: readonly AnalysisTx[], typical: number, span: number, months: number) => {
    const first = steady[0]!;
    const last = steady.at(-1)!;
    const cents = -typical;
    out.push({
      id: seriesId({ ...parseSeriesId(key)!, product: cents }),
      merchant: last.merchant,
      category: last.category,
      kind: "bill",
      cadence: "monthly",
      intervalDays: 30,
      occurrences: steady.length,
      firstDate: first.bookingDate,
      lastDate: last.bookingDate,
      nextDate: null,
      typicalAmountCents: cents,
      lastAmountCents: -last.amountCents,
      monthlyCents: cents,
      yearlyCents: cents * 12,
      perMonth: 1,
      monthsActive: span,
      active: daysBetween(last.bookingDate, today) <= LENDER_ACTIVE_DAYS,
      overdue: false,
      review: false,
      confidence: Math.round((months / span) * 100) / 100,
      priceChange: null,
      transactionIds: steady.map((t) => t.id),
    });
  };
  for (const [key, rows] of plans) for (const run of planRuns(rows)) asSeries(key, run, run.at(-1)!.amountCents, run.length, run.length);
  for (const [key, rows] of groups) {
    const typical = steadyBy(rows, () => "run").get("run");
    if (typical === undefined) continue;
    const steady = rows.filter((t) => Math.abs(t.amountCents - typical) <= Math.abs(typical) * STEADY_BAND).sort((a, b) => a.day - b.day);
    const first = steady[0]!;
    const last = steady.at(-1)!;
    const span = monthIndex(monthOf(last.bookingDate)) - monthIndex(monthOf(first.bookingDate)) + 1;
    const months = new Set(steady.map((t) => monthOf(t.bookingDate))).size;
    if (months < MIN_LOAN_CHARGES || months < LENDER_MONTH_SHARE * span || steady.length > span + 1) continue;
    asSeries(key, steady, typical, span, months);
  }
  return out;
}
