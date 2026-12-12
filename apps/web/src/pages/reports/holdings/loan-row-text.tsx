// Decision: which debt to pay down first (the words under a debt's name and rate in the Lainat table)
import { belowWhole, type LoanRow } from "@banking/core";
import { KIND_LABEL } from "../../../components/loans/labels.ts";
import { ACCOUNT_TYPE_LABEL, money, percent } from "../../../format.ts";
import { typedByText } from "../../../part.ts";
import { t } from "../../../text.ts";
import { dearWord } from "./holding-rows.ts";

/** A word under a loan's name unless it only repeats the name: "Asuntolaina" under the name "Asuntolaina". */
const unlessName = (word: string, name: string) => (word.trim().toLowerCase() === name.trim().toLowerCase() ? null : word);

/** A debt the viewer holds a part of says so, with the whole debt: the balance of the row is the part. */
function partText(l: LoanRow): string | null {
  if (!belowWhole(l.part) || l.wholeBalanceCents === undefined) return null;
  const share = (l.part.to - l.part.from) / l.part.of;
  const whole = money(l.wholeBalanceCents, false);
  return share === 0.5 ? t("rpt.ln_part_half", { whole }) : t("rpt.ln_part_share", { share: percent(share), whole });
}

/** What a debt's row says under its name: what kind of debt it is, the lender, whose it is and the part of it the viewer holds. */
export function about(l: LoanRow): string {
  const card = l.accountType === "credit_card";
  const kind = l.accountType
    ? card
      ? null
      : [t("rpt.ln_connected"), unlessName(ACCOUNT_TYPE_LABEL[l.accountType] ?? l.accountType, l.name)].filter(Boolean).join(" · ")
    : [unlessName(KIND_LABEL[l.kind], l.name), l.lender].filter(Boolean).join(" · ");
  return [kind, typedByText(l.typedBy), partText(l)].filter(Boolean).join(" · ");
}

/**
 * Core's rate of the debt, the plan's own, and the class word of a dear debt: a debt core cannot cost is said to be unknown, never shown as 0 %.
 * Under it what the figure holds: "korko + kulut" when each payment carries a fee, else the typed rate where it reads differently (the year's cost counts the interest monthly).
 */
export function rateCell(l: LoanRow) {
  const rateMilli = l.cost?.rateMilli ?? null;
  if (rateMilli === null) return <span className="loan-unknown">{t("bills.after_unknown")}</span>;
  const word = dearWord(l.cost?.costClass ?? null);
  const shown = percent(rateMilli / 100_000, 2);
  const typed = l.rateBp === null ? null : percent(l.rateBp / 10_000, 2);
  const sub = (l.cost?.feePerPaymentCents ?? 0) > 0 ? t("rpt.ln_rate_with_fees") : typed !== null && typed !== shown ? t("rpt.ln_rate_typed", { rate: typed }) : null;
  return (
    <>
      {shown}
      {word && <strong className="loan-class">{word}</strong>}
      {sub && <small className="loan-about">{sub}</small>}
    </>
  );
}
