// Decision: where the month stands so far: what came in, what went out against last month, where the spending ends and what that leaves
import type { ReactNode } from "react";
import { answerMoney, dayMonth, monthLong, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";
import { Card } from "../ui/Card.tsx";
import { PaceChart } from "./PaceChart.tsx";

/** The income rows of the running month to today, in Tapahtumat. */
const incomeHref = (from: string, to: string) => hashOf({ page: "transactions", params: new URLSearchParams({ from, to, kind: "income" }) });

const sumOf = (cents: number | null) => (cents === null ? "–" : answerMoney(cents));

/** One figure of the month: its name, the figure (a link where its rows are) and what it is set against. */
function MonthFigure({ label, figure, href, tone, delta, note, size = "l" }: { label: string; figure: string; href?: string; tone?: "good" | "bad"; delta?: { text: string; good: boolean }; note?: ReactNode; size?: "m" | "l" }) {
  const fig = <Figure text={figure} size={size} />;
  return (
    <div className="month-fig">
      <span className="kicker">{label}</span>
      <span className={tone ? `month-fig-row ${tone}` : "month-fig-row"}>
        {href ? <a href={href}>{fig}</a> : fig}
        {delta && <span className={`delta ${delta.good ? "delta-good" : "delta-bad"}`}>{delta.text}</span>}
      </span>
      {note && <span className="month-fig-note">{note}</span>}
    </div>
  );
}

/**
 * The running month in one panel: the spending so far with last month's by the same day as a chip, where the month
 * ends if it goes on so (`pace.projection`), the income and what it leaves (`front.month`), and the month's spending
 * day by day under them (PaceChart). The income and the difference say when the pay is still to come this month
 * (`front.upcoming.payday`), so a low figure before the payday does not read as a loss.
 */
export function Month({ data, today }: { data: DashboardData; today: string }) {
  const { front, pace } = data;
  if (!front) return null;
  const { month } = front;
  const from = `${today.slice(0, 7)}-01`;
  const name = monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "");
  const { previous } = pace;
  const previousName = previous ? monthLong(previous.month).replace(/ \d{4}$/, "") : "";
  // a chip only on the same days, or it would compare a part of a month with a whole one
  const sameDay = previous !== null && previous.day === Number(today.slice(8));
  const change = sameDay && month.spendCents !== null ? month.spendCents - previous.toToday : null;
  const pay = front.upcoming.payday;
  const payLater = pay !== null && pay.date > today && pay.date.slice(0, 7) === today.slice(0, 7);
  const difference = month.differenceCents;
  const end = pace.projection ? { low: pace.projection.low.at(-1)!, high: pace.projection.high.at(-1)! } : null;
  return (
    <Card className="home-month" title={name.replace(/^./u, (c) => c.toLocaleUpperCase())}>
      <div className="month-figs">
        <MonthFigure
          label={t("home.months_spend")}
          figure={sumOf(month.spendCents)}
          delta={change !== null && Math.abs(change) >= 100 ? { text: signedMoney(change), good: change < 0 } : undefined}
          note={change !== null && Math.abs(change) >= 100 ? t("home.pace_vs", { month: previousName }) : undefined}
        />
        {end && <MonthFigure label={t("home.pace_end")} figure={`${answerMoney(end.low).replace(/\s*€$/, "")}–${answerMoney(end.high)}`} size="m" />}
        <MonthFigure label={t("home.months_income")} figure={sumOf(month.incomeCents)} size="m" href={incomeHref(from, today)} note={payLater ? t("home.tile_pay_coming", { date: dayMonth(pay.date) }) : undefined} />
        <MonthFigure
          label={t("home.tile_difference")}
          figure={difference === null ? "–" : signedMoney(difference)}
          size="m"
          tone={difference !== null && difference >= 0 ? "good" : difference !== null && !payLater ? "bad" : undefined}
          note={payLater ? t("home.tile_before_pay") : undefined}
        />
      </div>
      <PaceChart pace={pace} today={today} />
    </Card>
  );
}
