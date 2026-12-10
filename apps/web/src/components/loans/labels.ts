/** The Finnish names of a loan's fields and choices, shared by the list and the form of the loans. */
import { MAX_LOAN_INTERVAL_MONTHS } from "@banking/core";
import { belowWhole, type Loan, type LoanKind, type LoanRow } from "@banking/core";
import { t } from "../../text.ts";

/** An object of labels whose text follows the member's language: each read asks the catalogue. */
function labels<K extends string>(codes: Record<K, () => string>): Record<K, string> {
  const out = {} as Record<K, string>;
  for (const key of Object.keys(codes) as K[]) Object.defineProperty(out, key, { enumerable: true, get: codes[key] });
  return out;
}

export const KIND_LABEL: Record<LoanKind, string> = labels({
  mortgage: () => t("rpt.ln_kind_mortgage"),
  consumer: () => t("rpt.ln_kind_consumer"),
  car: () => t("rpt.ln_kind_car"),
  student: () => t("rpt.ln_kind_student"),
  credit_line: () => t("rpt.ln_kind_credit_line"),
  card: () => t("rpt.ln_kind_card"),
  instalment: () => t("rpt.ln_kind_instalment"),
  other: () => t("rpt.ln_kind_other"),
});

/** The name of a reference rate in the member's language. */
export const referenceName = (reference: NonNullable<Loan["reference"]>): string => t(`rpt.ln_ref_${reference}`);

export const REPAYMENT_LABEL: Record<NonNullable<Loan["repayment"]>, string> = labels({
  annuity: () => t("rpt.ln_rep_annuity"),
  equal_principal: () => t("rpt.ln_rep_equal_principal"),
  fixed_instalment: () => t("rpt.ln_rep_fixed_instalment"),
  bullet: () => t("rpt.ln_rep_bullet"),
});

/** A field of the loan form. Name and kind stand above them. */
export type LoanFieldKey = "lender" | "balanceCents" | "balanceDate" | "grantedCents" | "limitCents" | "rateBp" | "reference" | "marginBp" | "rateReviewDate" | "rateStepDate" | "rateStepBp" | "repayment" | "intervalMonths" | "paymentCents" | "paymentFeeCents" | "endDate";

export const FIELD_LABEL: Record<LoanFieldKey, string> = labels({
  lender: () => t("set.loans.f_lender"),
  balanceCents: () => t("set.loans.f_balance"),
  balanceDate: () => t("set.loans.f_balance_date"),
  grantedCents: () => t("set.loans.f_granted"),
  limitCents: () => t("set.loans.f_limit"),
  rateBp: () => t("set.loans.f_rate"),
  reference: () => t("set.loans.f_reference"),
  marginBp: () => t("set.loans.f_margin"),
  rateReviewDate: () => t("set.loans.f_review"),
  rateStepDate: () => t("set.loans.f_step_date"),
  rateStepBp: () => t("set.loans.f_step_rate"),
  repayment: () => t("set.loans.f_repayment"),
  intervalMonths: () => t("set.loans.f_interval"),
  paymentCents: () => t("set.loans.f_payment"),
  paymentFeeCents: () => t("set.loans.f_fee"),
  endDate: () => t("set.loans.f_end"),
});

/** "kuukauden välein" for the common intervals, a plain count for the rest. */
export function intervalLabel(months: number): string {
  if (months === 1) return t("rpt.ln_every_month");
  if (months === 12) return t("rpt.ln_every_year");
  return t("rpt.ln_every_n", { n: months });
}

/** Whether the viewer can change the loan of a row: a loan they typed in themselves. */
export const changesLoan = (l: LoanRow): boolean => !l.id.startsWith("account:") && !l.typedBy;

/** Whether a loan's what-if can be worked out here: a loan the viewer typed in whole, which `GET /api/loans` sends. */
export const hasWhatIf = (l: LoanRow): boolean => !l.id.startsWith("account:") && !l.typedBy && !belowWhole(l.part);

/** The intervals the form offers, up to the longest one the server takes; a loan with another one keeps it. */
export const INTERVALS = [1, 2, 3, 6, MAX_LOAN_INTERVAL_MONTHS] as const;
