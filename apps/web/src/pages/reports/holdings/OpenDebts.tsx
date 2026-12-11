// Decision: which debts the page cannot show a balance for, so a lender or card missing from the totals is known
import type { LoansReport } from "@banking/core";
import { t } from "../../../text.ts";
import { FigureRow } from "./FigureRow.tsx";

/**
 * The debts Tarkistettavat asks of and the lists above do not hold (the server's `open`), named in one quiet row. A debt whose card the
 * cards list above already draws (`drawn`, the names of those cards) is not named again.
 */
export function OpenDebts({ open, drawn }: { open: LoansReport["open"]; drawn: readonly string[] }) {
  const names = [...new Set(open.map((d) => d.name).filter((n) => !drawn.includes(n)))];
  if (names.length === 0) return null;
  return (
    <section>
      <dl className="st-rows balance-rows balance-open">
        <FigureRow label={t("rpt.ln_no_balance")}>{names.join(", ")}</FigureRow>
      </dl>
    </section>
  );
}
