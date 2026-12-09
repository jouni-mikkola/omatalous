// Decision: where the month stands so far: what is on the accounts, what came in, what went out and what that leaves
import { useId } from "react";
import { answerMoney, dayMonth, monthLong, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Tiles, type TileItem } from "../Tiles.tsx";

/** The income rows of the running month to today, in Tapahtumat. */
const incomeHref = (from: string, to: string) => hashOf({ page: "transactions", params: new URLSearchParams({ from, to, kind: "income" }) });

const known = (cents: number | null): Pick<TileItem, "figure" | "unknown"> => (cents === null ? { figure: "–", unknown: true } : { figure: answerMoney(cents) });

/** The month's spending day by day against last month's: two cumulative lines on one scale, this month's ending today. */
function PaceSpark({ pace }: { pace: DashboardData["pace"] }) {
  const current = pace.current.filter((v): v is number => v !== null);
  const previous = pace.previous?.curve ?? [];
  const days = Math.max(pace.daysInMonth, previous.length, 2);
  const top = Math.max(1, ...current, ...previous);
  if (current.length < 2) return null;
  const W = 120;
  const H = 32;
  const line = (values: readonly number[]) => values.map((v, i) => `${i === 0 ? "M" : "L"}${((i / (days - 1)) * W).toFixed(1)},${(H - 2 - (v / top) * (H - 4)).toFixed(1)}`).join("");
  const end = current.length - 1;
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {previous.length > 1 && <path className="spark-prev" d={line(previous)} />}
      <path className="spark-now" d={line(current)} />
      <circle className="spark-dot" cx={(end / (days - 1)) * W} cy={H - 2 - (current[end]! / top) * (H - 4)} r="2.5" />
    </svg>
  );
}

/**
 * The running month as four tiles under its name: the money on the checking accounts now (`holdings.typeCents`), and the
 * month's income, spending and their difference (`front.month`, the figures of the chart of the months). The spending
 * has last month's by the same day as a chip and a line (`pace`); the income and the difference say when the pay is still
 * to come this month (`front.upcoming.payday`), so a low figure before the payday does not read as a loss.
 */
export function MonthTiles({ data, today }: { data: DashboardData; today: string }) {
  const titleId = useId();
  const { front } = data;
  if (!front) return null;
  const { month } = front;
  const from = `${today.slice(0, 7)}-01`;
  const { previous } = data.pace;
  const sameDay = previous !== null && previous.day === Number(today.slice(8));
  const previousNote = previous ? t(sameDay ? "home.fig_previous" : "home.tile_spent_previous_whole", { sum: answerMoney(previous.toToday) }) : undefined;
  // the chip is the difference of the two figures the note and the tile show; only on the same days, or it compares a part with a whole
  const change = sameDay && month.spendCents !== null ? month.spendCents - previous.toToday : null;
  const pay = front.upcoming.payday;
  const payLater = pay !== null && pay.date > today && pay.date.slice(0, 7) === today.slice(0, 7);
  const difference = month.differenceCents;
  const items: TileItem[] = [
    { label: t("home.tile_balance"), ...known(data.holdings.typeCents.checking) },
    { label: t("home.months_income"), ...known(month.incomeCents), href: incomeHref(from, today), note: payLater ? t("home.tile_pay_coming", { date: dayMonth(pay.date) }) : undefined },
    {
      label: t("home.months_spend"),
      ...known(month.spendCents),
      note: previousNote,
      delta: change !== null && Math.abs(change) >= 100 ? { text: signedMoney(change), good: change < 0 } : undefined,
      visual: <PaceSpark pace={data.pace} />,
    },
    { label: t("home.tile_difference"), ...(difference === null ? known(null) : { figure: signedMoney(difference), tone: difference >= 0 ? ("good" as const) : payLater ? undefined : ("bad" as const) }), note: payLater ? t("home.tile_before_pay") : undefined },
  ];
  return (
    <section className="home-tiles" aria-labelledby={titleId}>
      <h2 id={titleId}>{monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "").replace(/^./u, (c) => c.toLocaleUpperCase())}</h2>
      <Tiles items={items} />
    </section>
  );
}
