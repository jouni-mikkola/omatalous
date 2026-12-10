/**
 * A saved loan's balance moved forward over what the bank rows show. This file is the one owner of that walk (ADR 0004).
 *
 * The household types what a loan owes once, with the day. After that day every booked payment to the lender lowers the
 * balance and every credit the lender paid in raises it, on the day of the row, and the balance carries the interest of
 * the days between at the loan's rate. So an extra repayment shows at once, with no new balance to type, and the plan
 * (`loans.ts`) runs on from the day of the newest row: the payoff date moves with what was really paid.
 *
 * - The interest is an estimate: the days at the rate in force over a year of 365 days, 360 for a loan on a reference
 *   rate with a rate path. The known fee of a payment is added once in each month that pays.
 * - A loan is moved only when its rows can be told and its interest counted: a series key, a rate, something owed, no
 *   connected account (the bank's balance is the word there) and no card or credit line (its purchases are not rows
 *   of the lender). Any other loan stays as typed and its plan moves it, as before.
 * - The rows of a loan are the payments its series key names. Where the household has one saved loan of the payee on the
 *   account, every payment to that payee in a loan's category is the loan's, of any sum, and so is every credit the
 *   lender paid in (`creditDraws`, `drawnBy`): which row is a draw is decided in lender-runs.ts alone.
 */
import { billCents } from "./account-use.ts";
import type { AnalysisContext, AnalysisTx } from "./analysis/context.ts";
import { monthOf } from "./dates.ts";
import { creditDraws, drawnBy, LOAN_CATEGORIES } from "./lender-runs.ts";
import { rateDaysInterest } from "./loan-plan.ts";
import { countsDays, paymentFeeOf, rateDaysBetween } from "./loan-schedule.ts";
import { paysSeries } from "./loan-series-key.ts";
import { loansOf } from "./loans.ts";
import { parseSeriesId, seriesId } from "./series-id.ts";
import { type IsoDate, isRevolving, type Loan, type UserInputs } from "./types.ts";

/** One row of a loan's ledger: a payment to the lender is positive, a credit the lender paid in negative. */
export interface LedgerRow {
  date: IsoDate;
  cents: number;
}

/** Whether the rows can move this loan's balance (the file comment has the reasons). */
const tracks = (loan: Loan): boolean => loan.seriesKey !== null && !loan.accountId && !isRevolving(loan.kind) && loan.rateBp !== null && loan.balanceCents > 0;

/**
 * What a loan owes after the newest of its rows on or before `day`, and that row's day. Null when the loan is not one
 * the rows move, or has no row after its balance date: it then stays as typed.
 */
export function trackedBalance(loan: Loan, rows: readonly LedgerRow[], day: IsoDate): { cents: number; date: IsoDate } | null {
  if (!tracks(loan)) return null;
  const rateBp = loan.rateBp!;
  const yearDays = countsDays(loan) ? 360 : 365;
  const fee = paymentFeeOf(loan);
  const feeMonths = new Set<string>();
  let cents = loan.balanceCents;
  let at = loan.balanceDate;
  let moved = false;
  for (const row of [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.cents - b.cents))) {
    if (row.date <= loan.balanceDate || row.date > day || row.cents === 0) continue;
    cents += rateDaysInterest(cents, rateDaysBetween(loan.ratePath, rateBp, at, row.date), yearDays);
    if (row.cents > 0 && cents > 0 && !feeMonths.has(monthOf(row.date))) {
      feeMonths.add(monthOf(row.date));
      cents += fee;
    }
    cents = Math.max(0, cents - row.cents);
    at = row.date;
    moved = true;
  }
  return moved ? { cents, date: at } : null;
}

/** The key's payee on its account with no payment in it: every payment to the payee there. */
const payeeKey = (key: string): string | null => {
  const parts = parseSeriesId(key);
  return parts === null ? null : seriesId({ ...parts, product: null });
};

/** The ledger of each saved loan the rows can move, by loan id. */
function ledgers(ctx: Pick<AnalysisContext, "txs" | "today">, loans: readonly Loan[]): Map<string, LedgerRow[]> {
  const out = new Map<string, LedgerRow[]>();
  const tracked = loans.filter(tracks);
  if (!tracked.length) return out;
  const keys = loans.flatMap((l) => l.seriesKey ?? []);
  const paid = ctx.txs.filter((t) => t.amountCents < 0 && !t.isTransfer && t.status === "booked" && t.bookingDate <= ctx.today && LOAN_CATEGORIES.has(t.category));
  const draws = creditDraws(ctx.txs, ctx.today).filter((t) => t.status === "booked");
  const row = (t: AnalysisTx) => ({ accountId: t.accountId, merchant: t.merchant, amountCents: billCents(t) });
  for (const loan of tracked) {
    const key = loan.seriesKey!;
    const whole = payeeKey(key);
    const payee = parseSeriesId(key)?.merchant;
    if (whole === null || payee === undefined) continue;
    // another saved loan of the same payee on the account: each keeps to the payments its own key names
    const alone = loans.every((other) => other === loan || other.seriesKey === null || payeeKey(other.seriesKey) !== whole);
    const own = paid.filter((t) => (alone ? paysSeries(whole, row(t), []) : paysSeries(key, row(t), keys)));
    // a credit paid in names the lender and no loan: it is this loan's when no other saved loan is the lender's
    const onlyOfLender = loans.every((other) => other === loan || other.seriesKey === null || !drawnBy(parseSeriesId(other.seriesKey)?.merchant ?? "", payee));
    const drawn = onlyOfLender ? draws.filter((t) => drawnBy(t.merchant, payee)) : [];
    out.set(loan.id, [...own.map((t) => ({ date: t.bookingDate, cents: -billCents(t) })), ...drawn.map((t) => ({ date: t.bookingDate, cents: -billCents(t) }))]);
  }
  return out;
}

/**
 * The inputs with each saved loan at its tracked balance: `balanceCents` and `balanceDate` are those of its newest row
 * and `trackedFrom` the day the household typed. The loans carry their rate paths already, counted from the typed
 * balance date, so the fixings are left out and `loansOf` reads the loans as they are here. The list of the household's
 * debts (`debtsOf`) reads the loans through this; the split of past payments and the plan's questions read them as typed.
 */
export function trackedInputs(ctx: Pick<AnalysisContext, "txs" | "today">, inputs: UserInputs): UserInputs {
  const loans = loansOf(inputs);
  const rows = ledgers(ctx, loans);
  if (!rows.size) return inputs;
  let moved = false;
  const next = loans.map((loan): Loan => {
    const tracked = trackedBalance(loan, rows.get(loan.id) ?? [], ctx.today);
    if (tracked === null) return loan;
    moved = true;
    return { ...loan, balanceCents: tracked.cents, balanceDate: tracked.date, trackedFrom: loan.balanceDate };
  });
  if (!moved) return inputs;
  const { fixings: _counted, ...rest } = inputs;
  return { ...rest, loans: next };
}
