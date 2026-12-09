/**
 * Decision: on which day of the picked month each bill falls, and whether it comes before or after the pay.
 *
 * The month as a calendar: each bill on its day with its payee's mark and sum (an estimated sum under the dotted line), today and the days of a pay marked. On a
 * phone the same days are a vertical timeline of the days that hold a bill or a pay, and today. A bill's sum and day are
 * core's (`rows` of the bill calendar); a bill the money does not pay whole is marked from `billsBeforePayday`.
 */
import type { BillsBeforePayday } from "@banking/core";
import { daysInMonth } from "@banking/core";
import { css } from "../../css.ts";
import { answerMoney, mondayFirstWeekdays } from "../../format.ts";
import { t } from "../../text.ts";
import { Estimate } from "../Estimate.tsx";
import { MerchantAvatar } from "../MerchantAvatar.tsx";
import type { CalBill, CalMonth } from "./calendar-rows.ts";
import "../../styles/bills-days.css";

const pad = (day: number) => String(day).padStart(2, "0");

export function MonthDays({ month, today, before }: { month: CalMonth; today: string; before: BillsBeforePayday | null }) {
  const [y = 0, m = 1] = month.month.split("-").map(Number);
  const length = daysInMonth(month.month);
  // Monday is column 1
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const weekdays = mondayFirstWeekdays();
  const bills = new Map<string, CalBill[]>();
  const paydays = new Set<string>();
  for (const r of month.rows) {
    if (r.kind === "income") paydays.add(r.date);
    else bills.set(r.date, [...(bills.get(r.date) ?? []), r]);
  }
  const cover = new Map((before?.bills ?? []).map((b) => [`${b.date}|${b.name}`, b.state]));
  return (
    <div className="mdays">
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
          const cls = ["mday", list.length > 0 || pay || isToday ? "has-mark" : "", isToday ? "is-today" : "", pay ? "is-pay" : "", iso < today ? "is-past" : ""].filter(Boolean).join(" ");
          return (
            <li key={iso} className={cls} ref={day === 1 ? css({ "grid-column-start": String(offset + 1) }) : undefined} aria-current={isToday ? "date" : undefined}>
              <span className="mday-head">
                <span className="mday-n">{day}.</span>
                <span className="mday-wd">{weekdays[(offset + day - 1) % 7]}</span>
                {isToday && <span className="mday-tag mday-tag-today">{t("bills.cal_today")}</span>}
                {pay && <span className="mday-tag mday-tag-pay">{t("bills.day_pay")}</span>}
              </span>
              {list.length > 0 && (
                <ul className="mday-bills">
                  {list.map((b, k) => {
                    const state = cover.get(`${b.date}|${b.payee}`);
                    return (
                      <li key={`${b.payee}|${k}`} title={b.payee} className={`mbill${b.state === "paid" ? " is-paid" : b.state === "estimate" ? " is-estimate" : ""}${state === "short" || state === "split" ? " is-short" : ""}`}>
                        <MerchantAvatar name={b.payee} size="s" />
                        <span className="mbill-name">{b.payee}</span>
                        <span className="mbill-sum">
                          <Estimate when={b.state === "estimate"} mark="line">
                            {answerMoney(b.cents)}
                          </Estimate>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
