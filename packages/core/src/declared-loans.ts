/**
 * A saved loan of kind mortgage names the payment series it is paid by (`Loan.seriesKey`). That is the household's own
 * word that the series is its home loan, so the rows of the series are `mortgage`, though the bank row carries only a
 * lender's name and a reference number, which the lender rule reads as consumer credit (`loans`).
 *
 * Only a row that rule left as `loans` moves. A row the household or the run settled (own category, transfer, a return,
 * a payer's role) and any other category of the same payee stay as they are. Nothing here reads a name or an amount
 * alone: the row must be a payment of the saved series (`paysSeries`), or the next or previous payment of one. A
 * variable rate moves the payment many times, and a row `paysSeries` does not reach is still the series' when it follows
 * a payment taken a month on or back (`STEP_DAYS_MIN` to `STEP_DAYS` apart), on the same account and payee, and within `STEP_PERCENT` of it in size. Of the rows
 * in one reach the nearest in size is taken, so another loan of the same lender stays as it was, and a row another saved
 * loan's key names is never taken. Every step reads the rows of one payee, so a run of a single merchant
 * (`enrichIsland`) agrees with the full run.
 *
 * A saved loan of kind car names its series the same way, and its rows are `car_loan` by the same steps.
 *
 * A saved loan of kind card likewise names the series of its bills: a lender that issues cards and lends otherwise is paid
 * by its name alone, which the lender rule reads as a credit of unknown kind (`loans`), and the household's answer makes
 * those rows the card's bills (`card_bill`). A card's bill changes every month, so its key holds no amount and every
 * row of the payee on the account that the rule left as `loans`, that names no loan and that no other saved loan's key
 * names moves. One sum paid month after month beside sums that change (`steadyBy`, as `loanProposals` tells an
 * instalment) is an instalment of the same lender and stays a loan, unless a key with that amount names it.
 */
import { daysBetween, monthOf } from "./dates.ts";
import { fold, normalizeMerchant } from "./merchant.ts";
import { paysSeries } from "./loan-detect.ts";
import { STEADY_BAND, steadyBy } from "./returns.ts";
import { parseSeriesId } from "./series-id.ts";
import type { Loan, Transaction } from "./types.ts";
import { isLoanText } from "./wording.ts";

/** The series keys of the saved loans that are the home loan, in a fixed order so two lists compare. */
export function mortgageSeriesKeys(loans: readonly Loan[]): string[] {
  return loans.flatMap((loan) => (loan.kind === "mortgage" && loan.seriesKey ? [loan.seriesKey] : [])).sort();
}

/** The series keys of the saved car loans, in a fixed order so two lists compare. Their rows are `car_loan`, as the home loan's are `mortgage`. */
export function carSeriesKeys(loans: readonly Loan[]): string[] {
  return loans.flatMap((loan) => (loan.kind === "car" && loan.seriesKey ? [loan.seriesKey] : [])).sort();
}

/** The series keys of the saved card loans, in a fixed order so two lists compare. */
export function cardSeriesKeys(loans: readonly Loan[]): string[] {
  return loans.flatMap((loan) => (loan.kind === "card" && loan.seriesKey ? [loan.seriesKey] : [])).sort();
}

/** The payees of the saved loans' lenders, as a row's `merchant` reads, in a fixed order so two lists compare. A card's issuer is left out: it is paid for other things too. */
export function lenderMerchants(loans: readonly Loan[]): string[] {
  return lenderPayees(loans, (loan) => loan.kind !== "card");
}

/** The payees of the lenders of the saved student loans, which `applyDeclaredLenders` reads as `student_loan`. */
export function studentLenderMerchants(loans: readonly Loan[]): string[] {
  return lenderPayees(loans, (loan) => loan.kind === "student");
}

function lenderPayees(loans: readonly Loan[], wanted: (loan: Loan) => boolean): string[] {
  const payees = loans.flatMap((loan) => (wanted(loan) && loan.lender?.trim() ? [normalizeMerchant(loan.lender, null)] : []));
  return [...new Set(payees)].sort();
}

const SETTLED = new Set(["user", "transfer", "match", "payer"]);
/** A payment follows the one before it within this share of the smaller, or 1 EUR, as a rate reset moves it. */
const STEP_PERCENT = 15;
/** The gap between two payments of one series: a month, less the slack of a payment moved to a weekday, to a month and a half. */
const STEP_DAYS_MIN = 20;
const STEP_DAYS = 45;

const stepFits = (a: number, b: number) => Math.abs(a - b) <= Math.max(100, (STEP_PERCENT / 100) * Math.min(Math.abs(a), Math.abs(b)));

/** From each seed along `rows` (in the direction of the walk), takes the payment of the next reach that is nearest in size. */
function walk(rows: readonly Transaction[], seeds: ReadonlySet<string>, taken: Set<string>): void {
  const done = new Set<string>();
  for (const [at, seed] of rows.entries()) {
    if (!seeds.has(seed.id)) continue;
    let last = seed;
    let lastAt = at;
    while (!done.has(last.id)) {
      done.add(last.id);
      let best = -1;
      for (let i = lastAt + 1; i < rows.length; i++) {
        const gap = Math.abs(daysBetween(last.bookingDate, rows[i]!.bookingDate));
        if (gap > STEP_DAYS) break;
        if (gap < STEP_DAYS_MIN || !stepFits(last.amountCents, rows[i]!.amountCents)) continue;
        if (best < 0 || Math.abs(last.amountCents - rows[i]!.amountCents) < Math.abs(last.amountCents - rows[best]!.amountCents)) best = i;
      }
      if (best < 0) break;
      taken.add(rows[best]!.id);
      last = rows[best]!;
      lastAt = best;
    }
  }
}

/** Reads the rows of the saved card loans' series as `card_bill`. Changes `next` in place; no such loan, no change. */
export function applyDeclaredCards(next: readonly Transaction[], locked: ReadonlySet<string>, loans: readonly Loan[] | undefined): void {
  if (!loans?.length) return;
  const keys = cardSeriesKeys(loans);
  if (!keys.length) return;
  const others = loans.flatMap((loan) => loan.seriesKey ?? []);
  // a row another saved loan's key names is that loan's payment, such as an instalment of the same bank
  const rivals = others.filter((key) => !keys.includes(key));
  const withAmount = keys.filter((key) => typeof parseSeriesId(key)?.product === "number");
  const bills = next.filter((t) => {
    if (t.amountCents >= 0 || t.isTransfer || t.category !== "loans" || locked.has(t.id) || SETTLED.has(t.categorySource)) return false;
    if (isLoanText(fold([t.merchant, t.counterparty, t.description].filter(Boolean).join(" ")))) return false;
    if (rivals.some((rival) => paysSeries(rival, t, others))) return false;
    return keys.some((key) => paysSeries(key, t, others));
  });
  const instalments = steadyBesideChanging(bills);
  for (const t of bills) {
    if (instalments.has(t.id) && !withAmount.some((key) => paysSeries(key, t, others))) continue;
    Object.assign(t, { category: "card_bill", categorySource: "rule" });
  }
}

/**
 * The rows of one sum in three or more months (`steadyBy`) of a payee on an account, when three or more of those months
 * have another row of the payee too: an instalment paid beside a card's bill. A card paid one sum with an extra
 * payment now and then has no such months, so its rows all stay its bills.
 */
function steadyBesideChanging(rows: readonly Transaction[]): Set<string> {
  const payees = new Map<string, Transaction[]>();
  for (const t of rows) {
    const group = `${t.accountId}\0${t.merchant}`;
    payees.set(group, [...(payees.get(group) ?? []), t]);
  }
  const out = new Set<string>();
  for (const group of payees.values()) {
    const near = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * STEADY_BAND;
    const steady = new Set(
      group.filter((t) => {
        const typical = steadyBy(group, (o) => (near(o.amountCents, t.amountCents) ? "near" : null)).get("near");
        return typical !== undefined && near(t.amountCents, typical);
      }),
    );
    const months = (list: readonly Transaction[]) => new Set(list.map((t) => monthOf(t.bookingDate)));
    const changing = months(group.filter((t) => !steady.has(t)));
    if ([...months([...steady])].filter((m) => changing.has(m)).length >= 3) for (const t of steady) out.add(t.id);
  }
  return out;
}

/**
 * Reads a payment to the lender of a saved loan as `loans` (`student_loan` for a student loan) when the rules found no category for it: a lender's name that
 * holds no loan word ("Testilaina Oy" is one, "Esimerkkirahoitus" is not) is otherwise a shop. A row with a category of
 * its own, and every row the household or the run settled, stays. Changes `next` in place; no such loan, no change.
 */
export function applyDeclaredLenders(next: readonly Transaction[], locked: ReadonlySet<string>, loans: readonly Loan[] | undefined): void {
  if (!loans?.length) return;
  const lenders = new Set(lenderMerchants(loans));
  if (!lenders.size) return;
  // A payee that also lends a loan of another kind stays `loans`.
  const others = new Set(lenderPayees(loans, (loan) => loan.kind !== "card" && loan.kind !== "student"));
  const students = new Set(studentLenderMerchants(loans).filter((payee) => !others.has(payee)));
  for (const t of next) {
    if (t.amountCents < 0 && !t.isTransfer && t.category === "other" && lenders.has(t.merchant) && !locked.has(t.id) && !SETTLED.has(t.categorySource)) Object.assign(t, { category: students.has(t.merchant) ? "student_loan" : "loans", categorySource: "rule" });
  }
}

/**
 * Reads the rows of the series the household told are leases (`leaseKeys`, see lease.ts) as `leasing`, whatever the rules
 * made of them. A row the household or the run settled stays. Changes `next` in place; no key, no change.
 */
export function applyLeases(next: readonly Transaction[], locked: ReadonlySet<string>, leaseKeys: readonly string[] | undefined): void {
  if (!leaseKeys?.length) return;
  for (const t of next) {
    if (t.amountCents < 0 && !t.isTransfer && t.category !== "leasing" && !locked.has(t.id) && !SETTLED.has(t.categorySource) && leaseKeys.some((key) => paysSeries(key, t, leaseKeys))) Object.assign(t, { category: "leasing", categorySource: "rule" });
  }
}

/** Reads the rows of the saved home loans' series as `mortgage` and of the saved car loans' as `car_loan`. Changes `next` in place; no such loan, no change. */
export function applyDeclaredMortgages(next: readonly Transaction[], locked: ReadonlySet<string>, loans: readonly Loan[] | undefined): void {
  if (!loans?.length) return;
  applySeries(next, locked, loans, mortgageSeriesKeys(loans), "mortgage");
  // after the home loans, so a row a home loan's series took is not a car loan's to take
  applySeries(next, locked, loans, carSeriesKeys(loans), "car_loan");
}

/** Reads the rows of the series `keys` name as `category`, by the steps the head of this file tells. */
function applySeries(next: readonly Transaction[], locked: ReadonlySet<string>, loans: readonly Loan[], keys: readonly string[], category: "mortgage" | "car_loan"): void {
  if (!keys.length) return;
  const others = loans.flatMap((loan) => loan.seriesKey ?? []);
  const loanRows = next.filter((t) => t.amountCents < 0 && !t.isTransfer && (t.category === "loans" || t.category === category));
  for (const key of keys) {
    const rivals = others.filter((other) => other !== key);
    const payees = new Map<string, Transaction[]>();
    for (const t of loanRows) {
      if (rivals.some((rival) => paysSeries(rival, t, others))) continue;
      const group = `${t.accountId}\0${t.merchant}`;
      const rows = payees.get(group);
      if (rows) rows.push(t);
      else payees.set(group, [t]);
    }
    for (const rows of payees.values()) {
      const seeds = new Set(rows.filter((t) => paysSeries(key, t, others)).map((t) => t.id));
      if (!seeds.size) continue;
      const taken = new Set(seeds);
      const oldest = [...rows].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate) || a.id.localeCompare(b.id));
      walk(oldest, seeds, taken);
      walk(oldest.reverse(), seeds, taken);
      for (const t of rows) {
        if (taken.has(t.id) && t.category === "loans" && !locked.has(t.id) && !SETTLED.has(t.categorySource)) Object.assign(t, { category, categorySource: "rule" });
      }
    }
  }
}
