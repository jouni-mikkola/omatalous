/**
 * Loans the household pays and never typed in: a debt series that still runs every month is proposed as a loan, for the
 * page that lets the household save it (`Loan`, loans.ts) or say "Ei ole velan maksu".
 *
 * What is proposed: a series of `ctx.recurring` that is active, monthly, money out, in a loan's category (mortgage,
 * loans, student_loan), with three or more charges (two of a plan whose rows say so, `planRuns`) and one payment
 * reference, or any references when the payee is a lender and no instalment service (a consumer lender's invoice brings a new one each month). The charges are of at
 * least 20 € unless the payee is such a lender (`isLenderPayment`), whose payment is a loan's at any sum.
 * recurring.ts owns what a monthly series is and whether it still runs. A lender's payments of about one sum, about
 * one a calendar month, that it found no monthly series in (the day moves too much for a cadence) are one more series
 * (`lenderInstalments`). A known lender's payments no series tells, of any sum, two or more or after a credit it paid in
 * that is not paid back, are proposed with no monthly figure (`fewPayments`, lender-runs.ts).
 *
 * What a proposal knows is what the bank rows show: who is paid, how much, since when. The balance and the rate are
 * not on the rows, so a proposal has neither. Where the payment steps at the reviews of a euribor it names the euribor
 * and the next review (`euribor`), and where three reviews and the published fixings agree on what the loan may owe, a
 * range of it (`estimate`, loan-estimate.ts), which is shown as an estimate and added to no total.
 *
 * The key of a proposal is the series id with its payment, `out:<account>:<payee>#<cents>` (`seriesId`, ADR 0009). It
 * is what `Loan.seriesKey` holds once the loan is saved, and `loan-proposal:<key>` is the subject of the mark that
 * says "Ei ole velan maksu" (`notLoanMark`). The subject is the proposal's own: Laskut marks the same series as `series:<key>`,
 * and the marks table keeps one mark for a subject, so a shared subject would let Käytössä take "Ei ole velan maksu" away. The
 * payment is in the key so that a second loan from the same lender gets a key of its own.
 *
 * A payment is read at the bank's amount (`billCents`), also in a member's own view, where the rows of a joint account
 * hold the viewer's part: a loan is typed with its whole payment, so a proposal tells the whole payment, and a key
 * saved in one view names the series in the other. The key holds the bank's amount there too, also where the series id
 * holds the part (one of a lender's several series): a key is the same in every view.
 */
import { billCents } from "./account-use.ts";
import { type AnalysisContext, type AnalysisTx, standingById, standingOf } from "./analysis/context.ts";
import { referenceOf } from "./card-channel.ts";
import { isCut } from "./shared.ts";
import { cancelledSubjects, isCancelled, isContract } from "./commitments.ts";
import { monthOf } from "./dates.ts";
import { creditDraws, drawnKind, fewPayments, INSTALMENT_SERVICE, isKnownLender, isLenderPayment, LOAN_CATEGORIES, MIN_LOAN_PAYMENT_CENTS, owedAtLeast, planRuns } from "./lender-runs.ts";
import { baseInstalment } from "./loan-base.ts";
import { estimateLoanBalance, type LoanBalanceEstimate } from "./loan-estimate.ts";
import { inferLoanTerms } from "./loan-terms-infer.ts";
import { loansOf, typedBill } from "./loans.ts";
import { planAnswers } from "./plan-answer.ts";
import { fold } from "./merchant.ts";
import type { RecurringSeries } from "./recurring.ts";
import { parseSeriesId, seriesId } from "./series-id.ts";
import { STEADY_BAND, steadyBy } from "./returns.ts";
import type { IsoDate, LoanKind, LoanReference, UserInputs } from "./types.ts";
import { lenderInstalments, MIN_LOAN_CHARGES } from "./loan-lender-runs.ts";
import { leasesOf } from "./lease.ts";
import { names, notLoanKey } from "./loan-series-key.ts";
import { hasLoanText, withoutSwedishTwin } from "./wording-lenders.ts";
import { housingCharge } from "./wording-housing.ts";
import { hasPayeeForm, isCarFinanceText, isCreditIssuerText, isHousingCompanyName, isInsuranceText, isLeaseHintText, isLeaseText, isLenderName, isLoanText, isNamedLaina, isRent } from "./wording.ts";

/** A debt series that looks like a loan nobody saved. */
export interface LoanProposal {
  /** What `Loan.seriesKey` takes when the household saves the loan. */
  key: string;
  /** The series in `ctx.recurring` the proposal was made from. Its id changes when the payee gets a second series; `key` holds. */
  seriesId: string;
  /** Who is paid, as the series names it. */
  payee: string;
  accountId: string;
  /** The usual payment, positive, as the bank charges it: whole, also where the rows are cut to a part. It matches and names the loan; no total reads it. */
  paymentCents: number;
  /**
   * The base instalment the payee is paid (`baseInstalment`), whole as the bank charges it, for the payment field of the
   * loan's form. It reads every payment to the payee on the account where this is the payee's one proposal there, else
   * the proposal's own charges. Null when the rows show no base: the household types the payment.
   */
  baseCents: number | null;
  /** The euribor whose reviews the payments step at and the first review after the latest payment (`inferLoanTerms`), read from the rows `baseCents` reads. Absent where the payments show no review cycle, and for a plan. */
  euribor?: { reference: Exclude<LoanReference, "fixed">; nextReview: IsoDate };
  /** The range the loan may owe after its latest payment (`estimateLoanBalance`), from the same rows and the inputs' fixings. Absent where they tell none. */
  estimate?: LoanBalanceEstimate;
  /**
   * What the series costs a month in this view, positive: its `monthlyCents`, the figure Kiinteät and Laskut add up. It is
   * the viewer's part where the account is a joint one with a told split (ADR 0016) and the bank's whole payment
   * otherwise, so the unsaved loans total and the fixed costs say one figure for one loan. Null where the rows show no
   * monthly payment (`fewPayments`): a sum of these is not complete with one of them in it.
   */
  monthlyCents: number | null;
  /** What the payee is owed at least, from the credit it paid in less the payments since (`owedAtLeast`). Absent where it paid in none. */
  owedAtLeastCents?: number;
  /** The rows of a proposal no series holds (`fewPayments`). A series' proposal has its rows in its series. */
  rowIds?: readonly string[];
  /** Calendar months from the first payment seen to the last, both included. */
  months: number;
  firstDate: IsoDate;
  lastDate: IsoDate;
  /** The payments' category: mortgage, loans or student_loan. */
  category: string;
  /** A first choice for the form, from the category and the payee's words. The household decides. */
  kind: LoanKind;
  /**
   * The payee is a lender that issues cards and lends otherwise, named alone, and the sum changes (`isCreditIssuerText`):
   * a card, a credit line or a loan, which the rows do not tell. `kind` is then no guess, and Tarkistettavat asks the
   * kind among those three. Absent where the rows place a kind or suggest one.
   */
  kindUnknown?: true;
  /** The payee's or the payment's words suggest a lease of goods (`isLeaseHintText`): the card offers Leasing first. Absent otherwise. */
  leaseLikely?: true;
  /** The payment reference the payments share, null when the rows carry none. */
  reference: string | null;
  /**
   * Whether the app can place the loan: the household said what it is (`LOAN_KIND_QUESTION`), the category says (mortgage,
   * student loan), the payee is a car financer, or a payment over `MORTGAGE_PAYMENT_CENTS` of a home owner (a housing
   * company charge, no rent). A big payment that moves in small steps (a reference rate) has the kind mortgage unplaced. Otherwise `kind` is a guess and the front page asks "Mikä laina tämä on?" once.
   */
  placed: boolean;
  /**
   * An instalment plan of a payment service (Klarna and the like): the same sum in three or more months running, or two
   * whose rows say they pay in parts (`planRuns`).
   * Its balance is never assumed, so it is no debt in the totals, and the household is asked how many payments are left.
   */
  plan: boolean;
  /** What the household said of a plan's end (`PlanAnswer`), null while nothing is said. Always null for a loan that is no plan. */
  planAnswer: PlanAnswer | null;
}

/** What the payments tell of a proposal's loan, as the fields a row of it carries: only the ones that are told. */
export const readOf = (p: Pick<LoanProposal, "euribor" | "estimate">): Pick<LoanProposal, "euribor" | "estimate"> => ({ ...(p.euribor ? { euribor: p.euribor } : {}), ...(p.estimate ? { estimate: p.estimate } : {}) });

/** The household's word on a plan's end: unknown, or the month of its last payment. */
type PlanAnswer = { known: false } | { known: true; endMonth: string };

/** What the household answered when asked what a loan is, with the loan kind each answer stands for. */
export const LOAN_KIND_ANSWERS = ["mortgage", "car", "student", "consumer", "credit_line", "instalment", "other"] as const satisfies readonly LoanKind[];

/** The subject prefix of the answer: `question:loan-kind:<kind>:<series key>`, mark `in_use`. The latest answer for a series stands. */
const LOAN_KIND_QUESTION = "question:loan-kind:";

/** The answer's subject for a series key. */
export const loanKindSubject = (kind: (typeof LOAN_KIND_ANSWERS)[number], key: string): string => `${LOAN_KIND_QUESTION}${kind}:${key}`;

/** The kind and series key an answer's subject names, or null for any other subject and for a key no series has. The marks route asks it before it stores one. */
export function parseLoanKindSubject(subject: string): { kind: (typeof LOAN_KIND_ANSWERS)[number]; key: string } | null {
  if (!subject.startsWith(LOAN_KIND_QUESTION)) return null;
  const rest = subject.slice(LOAN_KIND_QUESTION.length);
  const kind = LOAN_KIND_ANSWERS.find((k) => rest.startsWith(`${k}:`));
  const key = kind ? rest.slice(kind.length + 1) : "";
  return kind && parseSeriesId(key)?.accountId ? { kind, key } : null;
}

/** An insurer, a landlord, a lessor and a housing company charging for its own loan are paid no loan of the household's. */
export const paidForOthers = (payee: string, text: string): boolean => isInsuranceText(text) || isRent(text) || isLeaseText(text) || isHousingCompanyName(payee);

/** A monthly instalment over this, paid by a home owner, is a mortgage. */
const MORTGAGE_PAYMENT_CENTS = 40000;

/** The largest step between two sums that a payment moving with a reference rate takes (the bank resets it every few months by a few percent). */
const RATE_STEP = 0.08;
/** Steps of that size that tell a payment follows a reference rate. */
const RATE_STEPS = 3;

/** Whether the payments changed in at least `RATE_STEPS` small steps: a variable-rate loan, which a fixed consumer credit and a card's bill are not. */
function followsRate(charges: readonly AnalysisTx[]): boolean {
  const sums = charges.map((t) => -billCents(t)).filter((cents, i, all) => i === 0 || cents !== all[i - 1]);
  return sums.filter((cents, i) => i > 0 && Math.abs(cents - sums[i - 1]!) <= sums[i - 1]! * RATE_STEP).length >= RATE_STEPS;
}

// loan-mark.ts holds the mark, so the web entry makes it without loading this file
export { notLoanMark } from "./loan-mark.ts";

export { notLoanKey, paysSeries, sameSeriesKey } from "./loan-series-key.ts";
export { lenderInstalments } from "./loan-lender-runs.ts";

/**
 * The series' usual payment as the bank charges it. On rows cut to the viewer's part the series knows the part alone,
 * and the answer is the bank's amount of the charge nearest to the usual one.
 */
function wholePayment(typicalCents: number, charges: readonly AnalysisTx[]): number {
  if (!charges.some(isCut)) return typicalCents;
  const off = (t: AnalysisTx) => Math.abs(-t.amountCents - typicalCents);
  return -billCents(charges.reduce((nearest, t) => (off(t) < off(nearest) ? t : nearest)));
}


/** The kind the category and the words place, and whether they do. A car financer is a lender too: the car comes first. */
function kindOf(category: string, text: string): { kind: LoanKind; placed: boolean } {
  if (category === "mortgage") return { kind: "mortgage", placed: true };
  if (category === "student_loan") return { kind: "student", placed: true };
  if (category === "car_loan") return { kind: "car", placed: true };
  if (isCarFinanceText(text)) return { kind: "car", placed: true };
  return { kind: isLenderName(text) ? "instalment" : "consumer", placed: false };
}

/**
 * The household pays a housing company's charge and no rent: the payee of a big instalment is then the lender of its
 * home. Read as Asuminen reads the charges (`buildHousing`): the words of the latest payment of an active contract.
 */
function ownsHome(ctx: Pick<AnalysisContext, "txs" | "recurring" | "standing">): boolean {
  const byId = standingById(ctx);
  let charged = false;
  for (const s of ctx.recurring) {
    if (s.category !== "housing" || !isContract(s)) continue;
    const last = s.transactionIds.map((id) => byId.get(id)).filter((t): t is AnalysisTx => !!t).sort((a, b) => a.day - b.day).at(-1);
    const kind = housingCharge(fold(s.merchant), fold(`${last?.counterparty ?? ""} ${last?.description ?? ""}`), false)?.kind;
    if (kind === "rent" || kind === "occupancy") return false;
    if (kind === "financing" || kind === "capital" || kind === "maintenance" || kind === "charge") charged = true;
  }
  return charged;
}

/** What the household answered of a series, asked of the series and its charges as `takenSeries` is: the latest answer whose key names it. */
function answeredKind(inputs: UserInputs): (s: RecurringSeries, charges: Charges) => LoanKind | null {
  const answers = inputs.marks.flatMap((m) => {
    const a = parseLoanKindSubject(m.subject);
    return a ? [{ ...a, at: m.markedAt }] : [];
  });
  if (!answers.length) return () => null;
  const loanKeys = loansOf(inputs).flatMap((loan) => loan.seriesKey ?? []);
  return (s, charges) => {
    const amounts = amountsOf(s, charges);
    return answers.filter((a) => names(a.key, s, amounts, loanKeys)).sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))[0]?.kind ?? null;
  };
}

/** What the household said of a plan's end, asked of the series and its charges as `answeredKind` is: the latest answer whose key names it. */
function answeredPlan(inputs: UserInputs): (s: RecurringSeries, charges: Charges) => PlanAnswer | null {
  const answers = [...planAnswers(inputs)];
  if (!answers.length) return () => null;
  const loanKeys = loansOf(inputs).flatMap((loan) => loan.seriesKey ?? []);
  return (s, charges) => {
    const amounts = amountsOf(s, charges);
    const found = answers.find(([key]) => names(key, s, amounts, loanKeys));
    return found ? (found[1] === null ? { known: false } : { known: true, endMonth: found[1] }) : null;
  };
}

/**
 * Whether a series is spoken for, asked of the series and its charges: a saved loan is linked to it (`Loan.seriesKey`),
 * or the household said "Ei ole velan maksu" of it. A key holds the payment as it was in the view that saved it, so the part
 * and the bank's amount of every charge are asked. The proposals and the home loans of the first page read the one
 * answer (`housing.ts`). With `amountOnly` a key with no amount, which names every series of the payee, takes none.
 */
export function takenSeries(inputs: UserInputs): (s: RecurringSeries, charges: Charges, amountOnly?: boolean) => boolean {
  const keys = [...loansOf(inputs).map((loan) => loan.seriesKey), ...inputs.marks.filter((m) => m.mark === "dismissed").map((m) => notLoanKey(m.subject)), ...leasesOf(inputs.marks).map((lease) => lease.key)].filter((key): key is string => !!key);
  const withAmount = keys.filter((key) => typeof parseSeriesId(key)?.product === "number");
  const loanKeys = loansOf(inputs).flatMap((loan) => loan.seriesKey ?? []);
  return (s, charges, amountOnly = false) => {
    const asked = amountOnly ? withAmount : keys;
    if (!asked.length) return false;
    const amounts = amountsOf(s, charges);
    return asked.some((key) => names(key, s, amounts, loanKeys));
  };
}

type Charges = readonly Pick<AnalysisTx, "amountCents" | "wholeCents">[];

/** The payments a key is asked against: the usual one and every charge, as the bank charged it and as the view holds it. */
const amountsOf = (s: RecurringSeries, charges: Charges): number[] => [s.typicalAmountCents, ...charges.flatMap((t) => [-t.amountCents, -billCents(t)])];

/**
 * Whether a payment typed for a loan that no series is linked to fits a series: asked as a stored key is (`names`), of
 * the series' own payee and account with the typed payment as its price, so `covers` owns how far apart the two may be.
 * The payment is the bank's, whole, also in a view that holds a part of the series.
 */
export function fitsPayment(paymentCents: number, s: RecurringSeries, charges: Charges): boolean {
  const own = parseSeriesId(s.id);
  return own !== null && names(seriesId({ ...own, product: paymentCents }), s, amountsOf(s, charges));
}

/**
 * The loans to propose today, the largest payment first. A series the household marked "Ei ole velan maksu" or cancelled, and one
 * a saved loan is linked to, is left out.
 */
export function loanProposals(ctx: Pick<AnalysisContext, "txs" | "recurring" | "standing" | "today">, inputs: UserInputs): LoanProposal[] {
  const monthly = ctx.recurring.filter((s) => s.active && s.cadence === "monthly" && (s.kind === "bill" || s.kind === "subscription") && (LOAN_CATEGORIES.has(s.category) || INSTALMENT_SERVICE.test(fold(s.merchant))));
  const instalments = lenderInstalments(ctx);
  const { txs } = standingOf(ctx);
  const series = [...ctx.recurring.filter((s) => s.kind !== "habit"), ...instalments];
  // the payments no series holds, of a payee with no running series
  const found = fewPayments(txs, series, ctx.today);
  const few = new Map(found.map((f) => [f.series.id, f.owedAtLeastCents]));
  const candidates = [...monthly, ...instalments.filter((s) => s.active), ...found.map((f) => f.series)];
  if (!candidates.length) return [];
  const byId = standingById(ctx);
  const draws = creditDraws(txs, ctx.today);
  const taken = takenSeries(inputs);
  // a payee paid sums that change on the account: a key with no amount is their answer, and one sum paid in the same
  // months as them (three or more, as `steadyBesideChanging` of declared-loans.ts reads) an instalment of the same
  // lender, asked on its own. The changing sums may be in the instalment's own series, which holds the lender's rows no
  // product holds (recurring.ts). A single credit pays one row a month, so its sum changing over time is no such month.
  const changingBeside = (s: RecurringSeries, charges: readonly AnalysisTx[], typical: number) => {
    const { accountId, merchant } = parseSeriesId(s.id)!;
    const beside = ctx.recurring.filter((o) => {
      const p = parseSeriesId(o.id);
      return o.active && o.id !== s.id && p?.direction === "out" && p.accountId === accountId && p.merchant === merchant;
    });
    const rows = [...charges, ...beside.flatMap((o) => o.transactionIds.flatMap((id) => byId.get(id) ?? []))];
    const near = (t: AnalysisTx) => Math.abs(t.amountCents - typical) <= Math.abs(typical) * STEADY_BAND;
    const changing = new Set(rows.filter((t) => !near(t)).map((t) => monthOf(t.bookingDate)));
    return [...new Set(rows.filter(near).map((t) => monthOf(t.bookingDate)))].filter((m) => changing.has(m)).length >= 3;
  };
  // a saved loan with a typed payment and no series linked takes one series it fits, as in Asuminen (housing.ts)
  const unlinked = loansOf(inputs).flatMap((loan) => (loan.seriesKey ? [] : [typedBill(loan, ctx.today)].filter((c): c is number => c !== null)));
  const cancelled = cancelledSubjects(inputs);
  const said = answeredKind(inputs);
  const planned = answeredPlan(inputs);
  const owner = ownsHome(ctx);

  const out: LoanProposal[] = [];
  const chargesOf = new Map<string, AnalysisTx[]>();
  for (const s of candidates) {
    const parts = parseSeriesId(s.id);
    if (!parts || parts.direction !== "out" || parts.product === "habit") continue;
    // a lender's few payments are a loan's at any sum: the rows show no plan to hold them to
    const fewOwed = few.get(s.id);
    const isFew = fewOwed !== undefined;
    const rows = s.transactionIds.map((id) => byId.get(id)).filter((t): t is AnalysisTx => !!t);
    const newest = rows.reduce<AnalysisTx | undefined>((a, t) => (a && a.day > t.day ? a : t), undefined);
    // a lender's payment is a loan's at any sum; the floor keeps a small fee or service of anyone else out
    const anySum = isFew || (!!newest && isLenderPayment(fold(newest.counterparty ?? s.merchant), fold([s.merchant, newest.counterparty, newest.description].filter(Boolean).join(" "))));
    const charges = anySum ? rows : rows.filter((t) => -billCents(t) >= MIN_LOAN_PAYMENT_CENTS);
    // two instalments whose rows say they pay in parts are a plan (`planRuns`); any other loan takes three charges
    if (!isFew && charges.length < MIN_LOAN_CHARGES && !planRuns(charges).length) continue;
    const paymentCents = isFew ? s.typicalAmountCents : wholePayment(s.typicalAmountCents, charges);
    if (!anySum && paymentCents < MIN_LOAN_PAYMENT_CENTS) continue;
    charges.sort((a, b) => a.day - b.day);
    const latest = charges.slice(-MIN_LOAN_CHARGES);
    const last = latest.at(-1)!;
    const payee = fold(last.counterparty ?? s.merchant);
    const text = fold([s.merchant, last.counterparty, last.description].filter(Boolean).join(" "));
    // separate invoices each bring their own reference and a contract keeps one, but a lender's monthly invoice names
    // the month; an instalment service's invoices are separate purchases
    const references = new Set(latest.map(referenceOf).filter((r) => r !== ""));
    // an instalment service is a plan only for the same sum in three months running, or two that say so; its other payments are purchases
    const plan = INSTALMENT_SERVICE.test(text);
    if (plan && planRuns(charges).length === 0) continue;
    // a lender that issues cards and lends otherwise, by its name alone: one sum month after month is an instalment, a sum
    // that changes may be a card's bill, a credit line's or a loan's, which only the household tells
    const issuer = isCreditIssuerText(text) && !isLoanText(text);
    const invoicedLoan = isLenderPayment(payee, text) || hasLoanText(payee) || issuer;
    if (references.size > 1 && !invoicedLoan && !plan) continue;
    // an insurer, a landlord, a lessor and a housing company charging for its own loan are paid no loan of the household's
    if (paidForOthers(payee, text)) continue;
    // Laina is a first name too: a person so named is a lender only when the payment text names the loan
    if (isNamedLaina(payee) && !hasPayeeForm(payee) && !isLoanText(fold(last.description ?? ""))) continue;
    if (isCancelled(cancelled, s)) continue;
    const typical = steadyBy(charges, () => "series").get("series");
    const steady = typical !== undefined;
    if (taken(s, charges) && (!steady || taken(s, charges, true) || !changingBeside(s, charges, typical))) continue;
    const fits = unlinked.findIndex((bill) => fitsPayment(bill, s, charges));
    if (fits >= 0) {
      unlinked.splice(fits, 1);
      continue;
    }
    // one of a lender's several series has its payment in the series id, and on rows cut to a part that is the part
    const cut = charges.some(isCut);
    const told = said(s, charges);
    const placing = kindOf(s.category, text);
    // the credit the payee paid in may name its kind ("Joustoluotot"), and a credit line is no mortgage whatever its payment
    const drawn = placing.placed ? null : drawnKind(draws, s.merchant);
    // a known lender's payment of about one sum month after month is a loan with no question: the kind stays a guess for the form
    const lender = steady && (isKnownLender(payee, text) || issuer);
    // an issuer's changing sum is no mortgage however large: a card's bill of a home owner is as large
    const kindUnknown = issuer && !steady && told === null && drawn === null && !placing.placed && !plan;
    const home = !kindUnknown && !placing.placed && drawn === null && owner && paymentCents > MORTGAGE_PAYMENT_CENTS;
    // a big payment that moves with a reference rate is likely a home loan, but unlike a home owner's it is only a guess for the form
    const rateHome = !home && !kindUnknown && !placing.placed && drawn === null && told === null && !plan && !isFew && paymentCents > MORTGAGE_PAYMENT_CENTS && followsRate(charges);
    const owed = isFew ? fewOwed : (owedAtLeast(txs, draws, s.merchant, ctx.today)?.cents ?? null);
    chargesOf.set(s.id, charges);
    out.push({
      // a sum that changes is no product: the key names every series of the payee on the account, as a card's does (unconnected-cards.ts)
      key: seriesId({ ...parts, product: kindUnknown ? null : cut ? paymentCents : (parts.product ?? paymentCents) }),
      seriesId: s.id,
      payee: withoutSwedishTwin(s.merchant),
      accountId: parts.accountId,
      paymentCents,
      baseCents: null,
      monthlyCents: isFew ? null : s.monthlyCents,
      ...(owed ? { owedAtLeastCents: owed } : {}),
      ...(isFew ? { rowIds: s.transactionIds } : {}),
      months: s.monthsActive,
      firstDate: s.firstDate,
      lastDate: s.lastDate,
      category: s.category,
      kind: told ?? drawn ?? (home || rateHome ? "mortgage" : placing.kind),
      placed: told !== null || home || placing.placed || lender || plan,
      ...(kindUnknown ? { kindUnknown: true as const } : {}),
      ...(isLeaseHintText(text) ? { leaseLikely: true as const } : {}),
      plan,
      planAnswer: plan ? planned(s, charges) : null,
      reference: references.size === 1 ? [...references][0]! : null,
    });
  }
  for (const p of out) {
    const alone = out.every((o) => o === p || o.accountId !== p.accountId || o.payee !== p.payee);
    const merchant = parseSeriesId(p.seriesId)?.merchant;
    const rows = alone ? txs.filter((t) => t.amountCents < 0 && !t.isTransfer && t.bookingDate <= ctx.today && t.accountId === p.accountId && t.merchant === merchant && LOAN_CATEGORIES.has(t.category)) : [];
    const paid = (rows.length ? rows : (chargesOf.get(p.seriesId) ?? [])).map((t) => ({ date: t.bookingDate, cents: -billCents(t) }));
    p.baseCents = baseInstalment(paid).cents;
    if (p.plan || p.kindUnknown) continue;
    const terms = inferLoanTerms(paid);
    if (!terms?.reference || !terms.nextReview) continue;
    p.euribor = { reference: terms.reference, nextReview: terms.nextReview };
    const estimate = estimateLoanBalance(paid, inputs.fixings);
    if (estimate) p.estimate = estimate;
  }
  return out.sort((a, b) => b.paymentCents - a.paymentCents || (a.key < b.key ? -1 : 1));
}
