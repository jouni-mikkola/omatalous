// Decision: which debts still need their balance typed, and where
import { t } from "../../../text.ts";
import "../../../styles/loans.css";

interface MissingBalance {
  id: string;
  name: string;
  /** Where the balance of a saved loan is typed; a debt nobody saved or that an account tells has none here, as the head of the page links to its question once. */
  href: string | null;
}

/** The debts with no balance as one short list, a link on each that can be changed here, in place of a row each in the table of the debts. */
export function MissingBalances({ rows }: { rows: readonly MissingBalance[] }) {
  if (rows.length === 0) return null;
  return (
    <section className="loan-blank">
      <h3 className="kicker">{t("rpt.ln_balance_missing")}</h3>
      <ul className="loan-blank-list">
        {rows.map((r) => (
          <li key={r.id}>{r.href ? <a href={r.href}>{r.name}</a> : r.name}</li>
        ))}
      </ul>
    </section>
  );
}
