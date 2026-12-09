// Decision: which payments leave the accounts in the next 30 days, day by day
import { useState } from "react";
import { css } from "../../css.ts";
import { dayHeading, dayMonth, rowMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Button } from "../ui/Button.tsx";
import { Card } from "../ui/Card.tsx";
import { MerchantAvatar } from "../MerchantAvatar.tsx";
import { billsHref } from "./RunwayParts.tsx";

type Row = NonNullable<DashboardData["front"]>["upcoming"]["rows"][number];

/** How many rows the agenda shows before its button: the next days, the rest is a click away. */
const FIRST = 5;

/** The rows in runs of one day, in the answer's order. */
function byDay(rows: readonly Row[]): { date: string; rows: Row[] }[] {
  const days: { date: string; rows: Row[] }[] = [];
  for (const r of rows) {
    const last = days.at(-1);
    if (last?.date === r.date) last.rows.push(r);
    else days.push({ date: r.date, rows: [r] });
  }
  return days;
}

/**
 * Tulossa: the payments of the next 30 days, a card's bill included, with the pay on its day (`front.upcoming`), as an
 * agenda: a day's badge and its payments beside it, and the payments' sum at the foot. What the payday leaves is the
 * first panel's (Payday). Every figure is a field of the answer; nothing is added up here.
 */
export function Upcoming({ data, today }: { data: DashboardData; today: string }) {
  const [all, setAll] = useState(false);
  const { front } = data;
  if (!front || front.upcoming.rows.length === 0) return null;
  const { rows, dueCents } = front.upcoming;
  const shown = all ? rows : rows.slice(0, FIRST);
  const largest = Math.max(1, ...rows.filter((r) => r.source !== "income").map((r) => -(r.cents ?? 0)));
  return (
    <Card title={t("home.coming_title")} action={<a data-tile="bills" href={billsHref}>{t("home.payments_all")}</a>} className="home-coming">
      <ol className="agenda">
        {byDay(shown).map((day) => {
          const [weekday, date] = dayHeading(day.date, today).split(" ");
          return (
            <li key={day.date} className="agenda-day">
              <time className="agenda-badge" dateTime={day.date}>
                <span className="agenda-weekday">{weekday}</span>
                <span className="agenda-date">{date}</span>
              </time>
              <ul className="agenda-rows">
                {day.rows.map((r, i) => (
                  <li key={`${i}:${r.source}:${r.name}:${r.cents}`} className={r.source === "income" ? "agenda-row is-pay" : "agenda-row"}>
                    {r.source === "income" ? <span className="agenda-pay-mark" aria-hidden="true" /> : <MerchantAvatar name={r.name} size="s" />}
                    <span className="agenda-name">
                      <span className="agenda-text">
                        {r.source === "income" ? t("home.coming_pay") : r.name}
                        <span className="sr-only">{`, ${dayMonth(r.date)}`}</span>
                      </span>
                      {r.source !== "income" && r.cents !== null && <span className="agenda-bar" aria-hidden="true" ref={css({ width: `${(Math.max(0, -r.cents) / largest) * 100}%` })} />}
                    </span>
                    <span className="agenda-sum num">{r.cents === null ? "–" : rowMoney(r.cents)}</span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>
      <div className="agenda-foot">
        {rows.length > FIRST ? <Button aria-expanded={all} onClick={() => setAll(!all)}>{all ? t("home.agenda_less") : t("home.agenda_more", { count: rows.length })}</Button> : <span />}
        <span className="agenda-total">
          {t("home.coming_total")} <b className="num">{rowMoney(-dueCents)}</b>
        </span>
      </div>
    </Card>
  );
}
