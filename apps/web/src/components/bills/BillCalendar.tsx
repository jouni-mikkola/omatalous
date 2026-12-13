// Decision: which days and months the bills fall on and how large each is, so a heavy week or a quarterly bill is seen before it comes
import { isPayCategory } from "@banking/core";
import { type ReactNode, useState } from "react";
import { BillGrid, billDelta, type GridBill } from "../../charts/BillGrid.tsx";
import { css } from "../../css.ts";
import { MonthBars } from "../../charts/MonthBars.tsx";
import { answerMoney, dayHeading, monthLong, rowMoney } from "../../format.ts";
import { t } from "../../text.ts";
import { HeroFigure } from "../HeroFigure.tsx";
import type { CalBill, Calendar } from "./calendar-rows.ts";
import "../../styles/bills-calendar.css";

const STATE_TEXT = { paid: "bills.total_paid", known: "bills.status_known", estimate: "bills.status_estimate", missed: "bills.status_missed" } as const;

/** The bills and loan payments of a month as the grid draws them: the ones a card or another account pays are in no sum, so not here. */
const isBlock = (r: CalBill): boolean => (r.kind === "bill" || r.kind === "loan") && !r.onCard;

/**
 * Laskut's panel: one month of the twelve as a calendar, the twelve months as bars under it to pick from, and over it the month's
 * figure with what is paid and what is still to pay. A tapped block fills the readout row under the grid (payee, sum, day, state
 * and the last three sums of its series) and tells the page, which brings the list to that bill. Every figure is core's calendar's.
 */
export function BillCalendar({ calendar, history, today, action, onPick }: { calendar: Calendar; history: ReadonlyMap<string, readonly (number | null)[]>; today: string; action: ReactNode; onPick: (seriesId: string | null) => void }) {
  const [monthKey, setMonthKey] = useState(calendar.months[0]!.month);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const month = calendar.months.find((m) => m.month === monthKey) ?? calendar.months[0]!;
  const blocks = month.rows.flatMap((r, i): (GridBill & { row: CalBill })[] => (isBlock(r) ? [{ key: String(i), date: r.date, payee: r.payee, cents: r.cents, state: r.state, row: r }] : []));
  const payDays = new Set(month.rows.filter((r) => r.kind === "income" && isPayCategory(r.category)).map((r) => r.date));
  const picked = blocks.find((b) => b.key === pickedKey) ?? null;
  const sums = picked?.row.seriesId ? (history.get(picked.row.seriesId) ?? []).filter((v): v is number => v !== null).slice(-3) : [];
  const change = picked?.row.diffCents === undefined ? null : billDelta(picked.row.diffCents);
  const running = month === calendar.months[0];
  const pick = (key: string | null) => {
    setPickedKey(key);
    onPick(blocks.find((b) => b.key === key)?.row.seriesId ?? null);
  };
  return (
    <section className="panel panel-teal bc-panel" aria-label={t("nav.bills")}>
      <header className="bc-head">
        <h2 className="finding">{t("nav.bills")}</h2>
        {action}
      </header>
      <div className="bc-readout">
        <div>
          <p className="kicker bc-label">{t("bills.hero_kicker", { month: monthLong(month.month) })}</p>
          <HeroFigure text={rowMoney(month.wholeBillsCents)} />
        </div>
        <div className="bc-totals">
          <ul className="bc-rows">
            {running && (
              <li>
                <span>{t("bills.total_paid")}</span>
                <b className="num">{rowMoney(month.paidCents)}</b>
              </li>
            )}
            <li>
              <span>{t("bills.total_coming")}</span>
              <b className="num">{rowMoney(month.billsCents)}</b>
            </li>
          </ul>
          {running && month.wholeBillsCents > 0 && (
            <div className="bc-progress" aria-hidden="true">
              <i ref={css({ "flex-grow": month.paidCents })} />
              <i ref={css({ "flex-grow": month.billsCents })} />
            </div>
          )}
        </div>
      </div>
      <BillGrid key={month.month} month={month.month} bills={blocks} payDays={payDays} today={today} pickedKey={picked?.key ?? null} onPick={pick} />
      <p className="bc-pick" aria-live="polite">
        {picked && (
          <>
            <b>{picked.payee}</b>
            <span className="num">{rowMoney(picked.cents)}</span>
            <span>{dayHeading(picked.date, today)}</span>
            <span className="bc-state" data-state={picked.state}>
              {t(STATE_TEXT[picked.state])}
              {change ? ` ${t("bills.diff_usual", { sum: change })}` : ""}
            </span>
            {sums.length > 0 && <span>{t("bills.last_sums", { sums: sums.map(answerMoney).join(" · ") })}</span>}
          </>
        )}
      </p>
      <ul className="bc-legend" aria-label={t("bills.legend")}>
        {(["paid", "known", "estimate", "missed"] as const).map((state) => (
          <li key={state}>
            <i data-state={state} aria-hidden="true" />
            {t(STATE_TEXT[state])}
          </li>
        ))}
      </ul>
      <MonthBars
        bars={calendar.months.map((m) => ({ month: m.month, totalCents: m.wholeBillsCents, estimateCents: m.estimateCents }))}
        picked={month.month}
        onPick={(next) => {
          setMonthKey(next);
          pick(null);
        }}
      />
    </section>
  );
}
