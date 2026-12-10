/**
 * What the payments of a loan nobody saved tell beside its fields: the euribor its payment steps with and the next
 * review, and the range it may owe (core `LoanProposal.euribor`, `LoanProposal.estimate`). The range is an estimate the
 * household checks against the lender's figure, so it is shown as one and filled into no field.
 */
import type { LoanProposal } from "@banking/core";
import { answerMoney, count, fullDate } from "../../format.ts";
import { t } from "../../text.ts";
import { referenceName } from "./labels.ts";
import "../../styles/loans.css";

export function LoanRead({ euribor, estimate }: { euribor?: LoanProposal["euribor"] | undefined; estimate?: LoanProposal["estimate"] | undefined }) {
  if (!euribor && !estimate) return null;
  return (
    <p className="loan-read">
      {euribor && <span>{t("set.start.read_euribor", { reference: referenceName(euribor.reference), date: fullDate(euribor.nextReview) })}</span>}
      {estimate && <span>{t("set.start.read_estimate", { low: count(estimate.lowCents / 100), high: answerMoney(estimate.highCents) })}</span>}
    </p>
  );
}
