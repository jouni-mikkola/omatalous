// Decision: what is owed to each lender the rows show, typed where the debts are listed
import type { LoanKind, LoanProposal } from "@banking/core";
import { lazy, Suspense, useState } from "react";
import { Button } from "../../../components/ui/Button.tsx";
import { money } from "../../../format.ts";
import { useApi } from "../../../hooks.ts";
import { t } from "../../../text.ts";
import type { LoansAnswer } from "../../../types.ts";
import "../../../styles/loans.css";
import "../../../styles/setup.css";

/** The fields come with the loan form's rules, which only a household with an unsaved lender needs: fetched when a row opens, beside the saved loans it waits for anyway. */
const LenderFields = lazy(async () => ({ default: (await import("../../../components/loans/LenderFields.tsx")).LenderFields }));

/** The id of the lenders' rows, for an address to name (#/balances#velan-tiedot). */
const LENDER_ROWS_ID = "velan-tiedot";

export interface LenderRow {
  key: string;
  name: string;
  kind: LoanKind;
  kindUnknown: boolean;
  baseCents: number | null;
  monthlyCents: number | null;
  euribor?: LoanProposal["euribor"];
  estimate?: LoanProposal["estimate"];
}

/**
 * The lenders the rows show and nobody saved, a row each with the fields of Aloitus (`LenderFields`): what is owed and
 * on which day, the rate, the instalment. One lender's fields are open at a time, the first to begin with. A save makes
 * the loan and reads the page's answer again, so the lender moves to the table of the debts with no page change.
 */
export function LenderRows({ lenders, today, onSaved }: { lenders: readonly LenderRow[]; today: string; onSaved: () => void }) {
  const loans = useApi<LoansAnswer>("/api/loans");
  const [picked, setPicked] = useState<string | null>(null);
  if (lenders.length === 0) return null;
  const open = lenders.some((l) => l.key === picked) ? picked : lenders[0]!.key;
  return (
    <section className="loan-blank" id={LENDER_ROWS_ID}>
      <h3 className="kicker">{t("rpt.ln_balance_missing")}</h3>
      <ul className="lender-rows">
        {lenders.map((l) => (
          <li key={l.key}>
            <div className="lender-row-head">
              <span className="lender-row-name">{l.name}</span>
              {l.monthlyCents !== null && <span className="lender-row-sum">{t("rpt.ln_per_month", { amount: money(l.monthlyCents) })}</span>}
              {open !== l.key && (
                <Button aria-label={`${t("set.start.loan_q")}: ${l.name}`} onClick={() => setPicked(l.key)}>
                  {t("set.start.loan_q")}
                </Button>
              )}
            </div>
            {open === l.key && loans.data && (
              <Suspense fallback={null}>
                <LenderFields
                  lender={l}
                  today={today}
                  answer={loans.data}
                  onSaved={() => {
                    loans.reload();
                    onSaved();
                  }}
                />
              </Suspense>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
