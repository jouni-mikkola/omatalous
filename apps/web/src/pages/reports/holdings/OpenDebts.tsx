// Decision: which debts the page cannot show yet and are asked in Tarkistettavat: a card whose purchases are missing and payments that stopped
import type { LoansReport } from "@banking/core";
import { answerMoney, date } from "../../../format.ts";
import { LOAN_TERMS_HASH } from "../../../routes.ts";
import { t } from "../../../text.ts";
import { FigureRow } from "./FigureRow.tsx";

/** The debts Tarkistettavat asks of and the lists above do not hold (the server's `open`), each with what is known of it and one link to where they are answered. */
export function OpenDebts({ open }: { open: LoansReport["open"] }) {
  if (open.length === 0) return null;
  return (
    <section>
      <h3 className="st-cap">{t("rpt.ln_open")}</h3>
      <dl className="st-rows balance-rows">
        {open.map((d) => (
          <FigureRow key={`${d.kind} ${d.name}`} label={d.name}>
            {[d.cents === null ? null : t("set.rc.card_bills_year", { amount: answerMoney(d.cents) }), d.date === null ? null : t(d.kind === "gap" ? "set.rc.card_rows_from" : "rpt.ln_ended_row", { date: date(d.date) })].filter(Boolean).join(" · ")}
          </FigureRow>
        ))}
      </dl>
      <a className="btn-link" href={LOAN_TERMS_HASH}>
        {t("rpt.ln_open_link")}
      </a>
    </section>
  );
}
