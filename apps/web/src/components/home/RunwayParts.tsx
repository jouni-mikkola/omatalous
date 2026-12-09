// Decision: what the sum left on the payday is made of, so the household can check it and see which part to change
import { answerMoney, plural, rowMoney } from "../../format.ts";
import { rangeText } from "../../format-range.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";

export type KnownRunway = Extract<NonNullable<NonNullable<DashboardData["home"]["runway"]>["leftOnPayday"]>, { known: true }>;

/** Laskut at its calendar, where each bill the sum takes off stands on its day; Tulossa's link is the one way there. */
export const billsHref = hashOf({ page: "bills", params: new URLSearchParams(), anchor: "laskut-kalenteri" });

/**
 * The parts of the sum left on the payday as rows, to the cent and with their sign: the balance, the bills, a regular
 * saving and the card bills before the payday, the expected everyday spending (with its usual range) and the sum left as
 * the last. The card debt whose bill falls on the payday or later takes nothing off the sum and is one quiet line under the
 * rows, and so is the rest of a card paid in parts. Each row is a field of `runway.parts`; nothing is added up here.
 */
export function RunwayParts({ runway, date }: { runway: KnownRunway; date: string }) {
  const { parts } = runway;
  // a card paid at its own pace takes nothing off before the payday: a row of 0 would sit next to the line of its rest
  const showCards = parts.cardBills.count > 0 && parts.cardBills.cents !== 0;
  // the range is of the spending taken off, so its ends are the spending as a positive sum, the least first
  const range = Math.round(parts.spending.lowCents / 100) === Math.round(parts.spending.highCents / 100) ? null : rangeText(-parts.spending.highCents, -parts.spending.lowCents);
  return (
    <>
      <dl className="home-rows">
        <div data-row="balance">
          <dt>{t("home.row_balance")}</dt>
          <dd className="num">{rowMoney(parts.balanceCents)}</dd>
        </div>
        <div data-row="bills">
          <dt>
            {t(showCards ? "rpt.buf_due" : "home.ledger_payments")}
            {parts.bills.count > 0 && (
              <>
                {" "}
                <span className="home-row-note">{plural(parts.bills.count, t("bills.u_bill"), t("bills.u_bills"))}</span>
              </>
            )}
          </dt>
          <dd className="num">{rowMoney(parts.bills.cents)}</dd>
        </div>
        {parts.saving.count > 0 && (
          <div data-row="saving">
            <dt>{t("home.row_saving")}</dt>
            <dd className="num">{rowMoney(parts.saving.cents)}</dd>
          </div>
        )}
        {showCards && (
          <div data-row="cards">
            <dt>
              {t("home.row_cards")} <span className="home-row-note">{plural(parts.cardBills.count, t("bills.u_bill"), t("bills.u_bills"))}</span>
            </dt>
            <dd className="num">{rowMoney(parts.cardBills.cents)}</dd>
          </div>
        )}
        <div data-row="spending">
          <dt>
            {t("home.row_spending", { days: String(runway.days) })}
            {range && " "}
            {range && <span className="home-row-note">{t("home.row_range", { range })}</span>}
          </dt>
          <dd className="num">{rowMoney(parts.spending.cents)}</dd>
        </div>
        <div data-row="left" data-tile="left">
          <dt>
            {t("home.row_left")}
            {runway.days === 0 && (
              <>
                {" "}
                <span className="home-row-note">{t("home.tile_left_today")}</span>
              </>
            )}
          </dt>
          <dd className="num">
            <Figure text={rowMoney(runway.leftCents)} size="m" />
          </dd>
        </div>
      </dl>
      {parts.laterCards.count > 0 && <p className="home-later-cards">{t("home.later_cards", { sum: answerMoney(parts.laterCards.cents), date })}</p>}
      {parts.pacedCards.count > 0 && <p className="home-later-cards">{t("home.paced_cards", { sum: answerMoney(parts.pacedCards.cents) })}</p>}
    </>
  );
}
