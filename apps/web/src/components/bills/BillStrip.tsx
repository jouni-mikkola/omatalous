// Decision: which days the bills of the next months fall on and how large each is, so a heavy week is seen before it comes
import { addDays, type BillsBeforePayday, daysBetween, monthEnd } from "@banking/core";
import { type KeyboardEvent, type PointerEvent, type ReactNode, useState } from "react";
import { LiveReadout } from "../../charts/kit/Readout.tsx";
import { css } from "../../css.ts";
import { answerMoney, dayHeading, monthLabel, monthLong, rowMoney } from "../../format.ts";
import { t, tn } from "../../text.ts";
import { HeroFigure } from "../HeroFigure.tsx";
import { Segmented } from "../ui/Segmented.tsx";
import type { CalBill, Calendar } from "./calendar-rows.ts";
import "../../styles/bills-strip.css";

type Span = "1" | "2" | "3";

/** The rows a day's readout names before it counts the rest. */
const NAMED_ROWS = 3;

interface Day {
  date: string;
  /** What the day's bills add up to: core's `billDays`, 0 on a day with none. */
  cents: number;
  /** The bills and loan payments still to pay that fall on the day, as the calendar lists them, the larger first. */
  bills: CalBill[];
  /** A pay falls on the day. */
  pay: CalBill[];
}

/** The days from today to the end of the last of the first `months` calendar months, each with its bills and pays. */
function daysOf(calendar: Calendar, months: number, today: string): Day[] {
  const shown = calendar.months.slice(0, months);
  const last = shown.at(-1);
  if (!last) return [];
  const rows = shown.flatMap((m) => m.rows);
  const sums = new Map(shown.flatMap((m) => m.billDays).map((d) => [d.date, d.cents]));
  return Array.from({ length: Math.max(1, daysBetween(today, monthEnd(last.month)) + 1) }, (_, i) => {
    const date = addDays(today, i);
    const mine = rows.filter((r) => r.date === date);
    const bills = mine.filter((r) => (r.kind === "bill" || r.kind === "loan") && r.state !== "paid" && !r.onCard).sort((a, b) => b.cents - a.cents);
    return { date, cents: sums.get(date) ?? 0, bills, pay: mine.filter((r) => r.kind === "income") };
  });
}

/** The next day from `from` in the direction of `step` that has a bill or a pay, else the end the key leads to. */
function stepDay(days: readonly Day[], from: number | null, step: 1 | -1): number {
  const start = from ?? (step === 1 ? -1 : days.length);
  for (let i = start + step; i >= 0 && i < days.length; i += step) if (days[i]!.bills.length + days[i]!.pay.length > 0) return i;
  return step === 1 ? days.length - 1 : 0;
}

/**
 * Laskut's page: the days from today to the end of the third month as one strip, a column a day with each bill a block sized by
 * its sum and the pays marked on the axis. The readout above is fixed: at rest it tells the running month's bills, paid and still
 * to pay, and the sum due before payday; under the pointer, a touch or the keys it tells the one day's bills. The switch picks how
 * many months the strip holds. Every figure is core's calendar's.
 */
export function BillStrip({ calendar, before, today, action }: { calendar: Calendar; before: BillsBeforePayday | null; today: string; action: ReactNode }) {
  const [span, setSpan] = useState<Span>("3");
  const [at, setAt] = useState<number | null>(null);
  const days = daysOf(calendar, Number(span), today);
  const picked = at !== null && at < days.length ? at : null;
  const day = picked === null ? null : days[picked]!;
  const month = calendar.months[0]!;
  const reach = Math.max(1, ...days.map((d) => d.cents)) * 1.05;
  const known = before !== null && before.moneyCents !== null && before.missingCents !== null && before.leftOverCount !== null;
  const shown = days.length;
  const indexAt = (e: PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.min(shown - 1, Math.max(0, Math.floor(((e.clientX - box.left) / Math.max(box.width, 1)) * shown)));
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") setAt(stepDay(days, picked, 1));
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") setAt(stepDay(days, picked, -1));
    else if (e.key === "Escape") setAt(null);
    else return;
    e.preventDefault();
  };
  const kicker = day ? dayHeading(day.date, today) : t("bills.hero_kicker", { month: monthLong(month.month) });
  const heroCents = day ? day.cents : month.wholeBillsCents;
  const named = day ? [...day.pay, ...day.bills] : [];
  const rest = named.slice(NAMED_ROWS);
  const restCents = rest.reduce((sum, r) => sum + r.cents, 0);
  return (
    <section className="panel panel-teal bs-panel" aria-label={t("nav.bills")}>
      <header className="bs-head">
        <h2 className="finding">{t("nav.bills")}</h2>
        <Segmented
          label={t("home.tl_span")}
          value={span}
          onChange={(next) => {
            setSpan(next);
            setAt(null);
          }}
          options={[
            { value: "1", label: t("home.tl_span_1") },
            { value: "2", label: t("home.tl_span_2") },
            { value: "3", label: t("home.tl_span_3") },
          ]}
        />
        {action}
      </header>
      <div className="bs-readout">
        <div>
          <p className="kicker bs-label">{kicker}</p>
          <HeroFigure text={answerMoney(heroCents)} />
        </div>
        <ul className="bs-rows">
          {day ? (
            <>
              {named.slice(0, NAMED_ROWS).map((r, i) => (
                <li key={`${i}:${r.payee}`} className={r.kind === "income" ? "is-in" : undefined}>
                  <span>{r.payee}</span>
                  <b className="num">{r.kind === "income" ? `+${rowMoney(r.cents)}` : rowMoney(r.cents)}</b>
                </li>
              ))}
              {rest.length > 0 && (
                <li>
                  <span>{tn(rest.length, "home.tl_more_one", "home.tl_more_many")}</span>
                  <b className="num">{rowMoney(restCents)}</b>
                </li>
              )}
            </>
          ) : (
            <>
              <li>
                <span>{t("bills.total_paid")}</span>
                <b className="num">{answerMoney(month.paidCents)}</b>
              </li>
              <li>
                <span>{t("bills.total_coming")}</span>
                <b className="num">{answerMoney(month.billsCents)}</b>
              </li>
              {before && (
                <li className={known && before.leftOverCount! > 0 ? "is-bad" : undefined}>
                  <span>{before.payday ? t("bills.hero_payday", { date: dayHeading(before.payday, today) }) : t("bills.hero_30")}</span>
                  <b className="num">{answerMoney(before.billsCents)}</b>
                </li>
              )}
            </>
          )}
        </ul>
      </div>
      <div className="bs-strip">
        <div
          className="bs-plot"
          role="group"
          tabIndex={0}
          aria-label={t("bills.strip_label")}
          onPointerDown={(e) => setAt(indexAt(e))}
          onPointerMove={(e) => setAt(indexAt(e))}
          onPointerLeave={(e) => e.pointerType === "mouse" && setAt(null)}
          onFocus={() => setAt((was) => was ?? stepDay(days, null, 1))}
          onBlur={() => setAt(null)}
          onKeyDown={onKey}
        >
          {days.map((d, i) => (
            <span key={d.date} className="bs-day" data-lit={i === picked ? "" : undefined} data-month-start={d.date.endsWith("-01") ? "" : undefined}>
              {d.bills.map((b, k) => (
                <i key={`${k}:${b.payee}`} className="bs-seg" data-estimate={b.state === "estimate" ? "" : undefined} ref={css({ height: `${(b.cents / reach) * 100}%` })} />
              ))}
              {d.pay.length > 0 && <i className="bs-pay" />}
            </span>
          ))}
        </div>
        <div className="bs-months" aria-hidden="true">
          {calendar.months.slice(0, Number(span)).map((m, i) => (
            <span key={m.month} ref={css({ "flex-grow": daysBetween(i === 0 ? today : `${m.month}-01`, monthEnd(m.month)) + 1 })}>
              {monthLabel(m.month)}
            </span>
          ))}
        </div>
      </div>
      <LiveReadout text={`${kicker} ${answerMoney(heroCents)}`} />
    </section>
  );
}
