// Decision: which payments leave the accounts next, and when the pay comes
import { answerMoney, dayHeading, rowMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";

/** How many rows Tulossa lists: the rest is in Laskut. */
const ROWS = 5;

/** Money coming in carries its plus, as a row of Tapahtumat does: the colour alone does not say the direction. */
const signed = (cents: number, text: string): string => (cents > 0 ? `+${text}` : text);

const billsHref = hashOf({ page: "bills", params: new URLSearchParams(), anchor: "laskut-kalenteri" });

/** Tulossa: the next payments and the pay of the next 30 days (`front.upcoming`), one hairline row each, the way to Laskut under them. */
export function Coming({ data, today }: { data: DashboardData; today: string }) {
  const rows = data.front?.upcoming.rows.slice(0, ROWS) ?? [];
  if (rows.length === 0) return null;
  return (
    <section className="home-coming" aria-labelledby="home-coming-title">
      <h2 id="home-coming-title" className="list-title home-coming-title">{t("home.coming_title")}</h2>
      <ol className="home-coming-rows">
        {rows.map((r, i) => (
          <li key={`${i}:${r.date}:${r.name}`} className={r.source === "income" ? "is-pay" : undefined}>
            <time dateTime={r.date}>{dayHeading(r.date, today)}</time>
            <span>{r.source === "income" ? t("home.coming_pay") : r.name}</span>
            <b className="num">{r.cents === null ? "–" : r.pay?.kind === "varies" ? t("home.coming_about", { amount: signed(r.cents, answerMoney(r.cents)) }) : signed(r.cents, rowMoney(r.cents))}</b>
          </li>
        ))}
      </ol>
      <a data-tile="bills" className="home-coming-all" href={billsHref}>
        {t("home.payments_all")}
      </a>
    </section>
  );
}
