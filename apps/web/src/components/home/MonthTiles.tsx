// Decision: where the month stands so far: what is on the accounts, what came in, what went out and what that leaves
import { useId } from "react";
import { answerMoney, monthLong, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Tiles, type TileItem } from "../Tiles.tsx";

/** The income rows of the running month to today, in Tapahtumat. */
const incomeHref = (from: string, to: string) => hashOf({ page: "transactions", params: new URLSearchParams({ from, to, kind: "income" }) });

const known = (cents: number | null): Pick<TileItem, "figure" | "unknown"> => (cents === null ? { figure: "–", unknown: true } : { figure: answerMoney(cents) });

/**
 * The running month as four tiles under its name: the money on the checking accounts now (`holdings.typeCents`), and the
 * month's income, spending and their difference (`front.month`, the figures of the chart of the months), the spending with
 * last month's by the same day (`pace.previous`). The income leads to its rows; the spending report is linked by the categories card. Nothing is added up here.
 */
export function MonthTiles({ data, today }: { data: DashboardData; today: string }) {
  const titleId = useId();
  const { front } = data;
  if (!front) return null;
  const { month } = front;
  const from = `${today.slice(0, 7)}-01`;
  const { previous } = data.pace;
  const previousNote = previous ? t(previous.day === Number(today.slice(8)) ? "home.fig_previous" : "home.tile_spent_previous_whole", { sum: answerMoney(previous.toToday) }) : undefined;
  const difference = month.differenceCents;
  const items: TileItem[] = [
    { label: t("home.tile_balance"), ...known(data.holdings.typeCents.checking) },
    { label: t("home.months_income"), ...known(month.incomeCents), href: incomeHref(from, today) },
    { label: t("home.months_spend"), ...known(month.spendCents), note: previousNote },
    { label: t("home.tile_difference"), ...(difference === null ? known(null) : { figure: signedMoney(difference), tone: difference < 0 ? ("bad" as const) : ("good" as const) }) },
  ];
  return (
    <section className="home-tiles" aria-labelledby={titleId}>
      <h2 id={titleId}>{monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "").replace(/^./u, (c) => c.toLocaleUpperCase())}</h2>
      <Tiles items={items} />
    </section>
  );
}
