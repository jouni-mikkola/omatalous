/**
 * Decision: on which day of the picked month each bill falls, whether it is paid and whether it comes before or after the pay, and what
 * the month leaves after its bills.
 *
 * The month's own figures (paid, unpaid, income, left after the bills; core's `paidCents`, `billsCents`, `incomeCents`, `afterCents`)
 * above the month as a calendar: each bill on its day on one line with its payee's mark and sum (an estimated sum under the dotted
 * line), today and the days of a pay marked. A day shows three bills and a "+N" that opens the rest. On a phone the same days are a
 * vertical timeline of the days that hold a bill or a pay, and today, with every bill. The rows are the ones core's sums count: a
 * bill paid from a card or another account and a saving are not days here. A bill the money does not pay whole is marked from
 * `billsBeforePayday`.
 */
import type { BillsBeforePayday } from "@banking/core";
import { daysInMonth } from "@banking/core";
import { useState } from "react";
import { css } from "../../css.ts";
import { answerMoney, mondayFirstWeekdays } from "../../format.ts";
import { t } from "../../text.ts";
import { Estimate } from "../Estimate.tsx";
import { MerchantAvatar } from "../MerchantAvatar.tsx";
import type { CalBill, CalMonth } from "./calendar-rows.ts";
import "../../styles/bills-days.css";

const pad = (day: number) => String(day).padStart(2, "0");
/** Bills a day of the desktop calendar shows before its "+N". */
const SHOWN_PER_DAY = 3;

export function MonthDays({ month, today, before }: { month: CalMonth; today: string; before: BillsBeforePayday | null }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [y = 0, m = 1] = month.month.split("-").map(Number);
  const length = daysInMonth(month.month);
  // Monday is column 1
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const weekdays = mondayFirstWeekdays();
  const bills = new Map<string, CalBill[]>();
  const paydays = new Set<string>();
  for (const r of month.rows) {
    if (r.kind === "income") paydays.add(r.date);
    else if ((r.kind === "bill" || r.kind === "loan") && !r.onCard) bills.set(r.date, [...(bills.get(r.date) ?? []), r]);
  }
  const cover = new Map((before?.bills ?? []).map((b) => [`${b.date}|${b.name}`, b.state]));
  const toggle = (iso: string) =>
    setOpened((prev) => {
      const next = new Set(prev);
      if (!next.delete(iso)) next.add(iso);
      return next;
    });
  const stats: { key: string; label: string; cents: number }[] = [
    ...(month.paidCents > 0 ? [{ key: "paid", label: t("bills.total_paid"), cents: month.paidCents }] : []),
    { key: "coming", label: t("bills.total_coming"), cents: month.billsCents },
    ...(month.incomeCents > 0 ? [{ key: "income", label: t("bills.month_income"), cents: month.incomeCents }] : []),
    ...(month.afterCents !== null ? [{ key: "after", label: t("bills.month_after"), cents: month.afterCents }] : []),
  ];
  return (
    <div className="mdays">
      <dl className="mdays-stats">
        {stats.map((s) => (
          <div key={s.key}>
            <dt>{s.label}</dt>
            <dd>{answerMoney(s.cents)}</dd>
          </div>
        ))}
      </dl>
      <ol className="mdays-head" aria-hidden="true">
        {weekdays.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ol>
      <ol className="mdays-grid">
        {Array.from({ length }, (_, i) => i + 1).map((day) => {
          const iso = `${month.month}-${pad(day)}`;
          const list = bills.get(iso) ?? [];
          const pay = paydays.has(iso);
          const isToday = iso === today;
          const marked = list.length > 0 || pay || isToday;
          const open = opened.has(iso);
          const more = list.length - SHOWN_PER_DAY;
          const cls = ["mday", marked ? "has-mark" : "", isToday ? "is-today" : "", pay ? "is-pay" : "", iso < today ? "is-past" : ""].filter(Boolean).join(" ");
          return (
            <li key={iso} className={cls} ref={day === 1 ? css({ "grid-column-start": String(offset + 1) }) : undefined} aria-current={isToday ? "date" : undefined} aria-hidden={marked ? undefined : true}>
              <span className="mday-head">
                <span className="mday-n">{day}.</span>
                <span className="mday-wd">{weekdays[(offset + day - 1) % 7]}</span>
                {isToday && <span className="mday-tag mday-tag-today">{t("bills.cal_today")}</span>}
                {pay && <span className="mday-tag mday-tag-pay">{t("bills.day_pay")}</span>}
              </span>
              {list.length > 0 && (
                <ul className="mday-bills" data-open={open ? "" : undefined}>
                  {list.map((b, k) => {
                    const state = cover.get(`${b.date}|${b.payee}`);
                    const short = state === "short" || state === "split";
                    const paid = b.state === "paid";
                    return (
                      <li key={`${b.payee}|${k}`} title={b.payee} className={`mbill${paid ? " is-paid" : b.state === "estimate" ? " is-estimate" : ""}${short ? " is-short" : ""}${k >= SHOWN_PER_DAY ? " mbill-extra" : ""}`}>
                        <MerchantAvatar name={b.payee} size="s" />
                        <span className="mbill-name">{b.payee}</span>
                        <span className="mbill-sum">
                          {(paid || short) && (
                            <>
                              <span className="mbill-flag" aria-hidden="true">
                                {paid ? "✓" : "✕"}
                              </span>
                              <span className="sr-only">{paid ? t("bills.total_paid") : t("bills.bar_short")} </span>
                            </>
                          )}
                          <Estimate when={b.state === "estimate"} mark="line">
                            {answerMoney(b.cents)}
                          </Estimate>
                        </span>
                      </li>
                    );
                  })}
                  {more > 0 && (
                    <li className="mbill-more">
                      <button type="button" className="btn-link mbill-more-btn" aria-expanded={open} aria-label={open ? t("bills.cal_less") : t("bills.cal_more", { count: String(more) })} onClick={() => toggle(iso)}>
                        {open ? "−" : `+${more}`}
                      </button>
                    </li>
                  )}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
