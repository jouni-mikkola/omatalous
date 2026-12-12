// Decision: what the household pays for leases beside its loans, and until when
import type { LeaseLine } from "@banking/core";
import { money, monthLabel } from "../../../format.ts";
import { t } from "../../../text.ts";
import "../../../styles/loans.css";
import "../../../styles/setup.css";

/** The leases of the household, a line each: payee, what it costs a month and its last month when known. A lease owes nothing, so no balance. */
export function LeaseRows({ leases }: { leases: readonly LeaseLine[] }) {
  if (leases.length === 0) return null;
  return (
    <section className="loan-blank">
      <h4 className="kicker">{t("set.rc.lease")}</h4>
      <ul className="lender-rows">
        {leases.map((l, i) => (
          <li key={`${l.payee}:${i}`}>
            <span className="loan-read">
              <span className="lender-row-name">{l.payee}</span>
              <span className="lender-row-sum">{t("rpt.ln_per_month", { amount: money(l.monthlyCents) })}</span>
              {l.endMonth !== null && (
                <span>
                  {t("set.rc.last_month")} {monthLabel(l.endMonth, true)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
