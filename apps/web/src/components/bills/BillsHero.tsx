/**
 * Decision: how much of this month's bills is paid and how much is still to come, whether the money on the accounts
 * pays what falls due before payday, and which bill is next, so the household moves money or a due date in time.
 *
 * The running month's bills as one bar, paid against still to come (`paidCents`, `billsCents` of core's bill calendar),
 * the sum due before payday (`billsBeforePayday`) with the bills the money does not pay whole, and the next bill still
 * to pay. Every figure is core's; the page adds up nothing.
 */
import type { BillsBeforePayday } from "@banking/core";
import type { ReactNode } from "react";
import { css } from "../../css.ts";
import { answerMoney, date, dayHeading, monthLong } from "../../format.ts";
import { t, tn } from "../../text.ts";
import { Figure } from "../Figure.tsx";
import { MerchantAvatar } from "../MerchantAvatar.tsx";
import type { Calendar, CalBill, CalMonth } from "./calendar-rows.ts";
import "../../styles/bills-hero.css";

const BALANCES_HASH = "#/settings/banks";

/** The first bill or loan payment from today on that is not paid yet, in the calendar's order. */
function nextBill(calendar: Calendar, today: string): CalBill | null {
  for (const m of calendar.months) {
    const found = m.rows.find((r) => (r.kind === "bill" || r.kind === "loan") && r.state !== "paid" && r.date >= today);
    if (found) return found;
  }
  return null;
}

export function BillsHero({ calendar, month, before, today, action }: { calendar: Calendar; month: CalMonth; before: BillsBeforePayday | null; today: string; action: ReactNode }) {
  const whole = month.wholeBillsCents;
  const next = nextBill(calendar, today);
  const known = before !== null && before.moneyCents !== null && before.missingCents !== null && before.leftOverCount !== null;
  const nextState = next && before ? before.bills.find((b) => b.date === next.date && b.name === next.payee) : undefined;
  return (
    <section className="card bills-hero" aria-labelledby="bills-hero-h">
      <div className="bills-hero-main">
        <h2 id="bills-hero-h" className="kicker">
          {t("bills.hero_kicker", { month: monthLong(month.month) })}
        </h2>
        <p className="bills-hero-fig">
          <Figure text={answerMoney(month.billsCents)} size="l" />
          <span className="bills-hero-fig-label">{t("bills.total_coming")}</span>
        </p>
        {/* a bar with nothing paid in it is an empty track that reads as broken: it appears with the first payment */}
        {month.paidCents > 0 && (
          <div className="bills-hero-bar" aria-hidden="true">
            <span className="bills-hero-paid" ref={css({ width: `${whole > 0 ? (month.paidCents / whole) * 100 : 0}%` })} />
          </div>
        )}
        <dl className="bills-hero-stats">
          {month.paidCents > 0 && (
            <div>
              <dt>
                <span className="bills-hero-key bills-hero-key-paid" aria-hidden="true" />
                {t("bills.total_paid")}
              </dt>
              <dd>{answerMoney(month.paidCents)}</dd>
            </div>
          )}
          {before && before.bills.length > 0 && (
            <div>
              <dt>{before.payday ? t("bills.hero_payday", { date: date(before.payday, today) }) : t("bills.hero_30")}</dt>
              <dd>{answerMoney(before.billsCents)}</dd>
            </div>
          )}
        </dl>
        {before && before.bills.length > 0 && (
          <p className="bills-hero-cover">
            {known ? (
              before.leftOverCount! > 0 ? (
                <span className="bills-hero-chip bills-hero-chip-bad">
                  {tn(before.leftOverCount!, "bills.bar_over_one", "bills.bar_over_many")} · {t("bills.bar_lack", { sum: answerMoney(before.missingCents!) })}
                </span>
              ) : (
                <span className="bills-hero-chip bills-hero-chip-good">{t("bills.bar_enough")}</span>
              )
            ) : (
              <a className="btn-link" href={BALANCES_HASH}>
                {t("bills.bar_add_balance")}
              </a>
            )}
          </p>
        )}
      </div>
      <div className="bills-hero-next">
        {next ? (
          <>
            <p className="kicker">{t("bills.hero_next")}</p>
            <p className="bills-hero-next-who">
              <MerchantAvatar name={next.payee} size="l" />
              <span className="bills-hero-next-name">{next.payee}</span>
            </p>
            <p className="bills-hero-next-fig">
              <Figure text={answerMoney(next.cents)} size="m" />
              <span className="bills-hero-next-day">{dayHeading(next.date, today)}</span>
            </p>
            {nextState && nextState.state !== "covered" && nextState.state !== null && (
              <p className="bills-hero-cover">
                <span className="bills-hero-chip bills-hero-chip-bad">{nextState.state === "split" ? t("bills.bar_split", { covered: answerMoney(nextState.coveredCents), missing: answerMoney(nextState.missingCents) }) : t("bills.bar_short")}</span>
              </p>
            )}
          </>
        ) : (
          <p className="kicker">{t("bills.hero_none")}</p>
        )}
        <div className="bills-hero-action">{action}</div>
      </div>
    </section>
  );
}
