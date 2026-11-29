// Decision: where the month stands so far: what is on the accounts, what came in, what went out and what that leaves
import { answerMoney, monthLong, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { Tiles, type TileItem } from "../Tiles.tsx";

/** The rows of the running month to today, narrowed by `extra`, in Tapahtumat. */
const rowsHref = (from: string, to: string, extra: Record<string, string> = {}) => hashOf({ page: "transactions", params: new URLSearchParams({ from, to, ...extra }) });

const known = (cents: number | null): Pick<TileItem, "figure" | "unknown"> => (cents === null ? { figure: "–", unknown: true } : { figure: answerMoney(cents) });

/**
 * The running month as four tiles under its name: the money on the checking accounts now (`holdings.typeCents`), and the
 * month's income, spending and their difference (`front.month`, the figures of the chart of the months), the spending with
 * last month's by the same day (`pace.previous`). Each tile leads to the rows it is made of. Nothing is added up here.
 */
export function MonthTiles({ data, today }: { data: DashboardData; today: string }) {
  const { front } = data;
  if (!front) return null;
  const { month } = front;
  const from = `${today.slice(0, 7)}-01`;
  const { previous } = data.pace;
  const previousNote = previous ? t(previous.day === Number(today.slice(8)) ? "home.fig_previous" : "home.tile_spent_previous_whole", { sum: answerMoney(previous.toToday) }) : undefined;
  const difference = month.differenceCents;
  const items: TileItem[] = [
    { label: t("home.tile_balance"), ...known(data.holdings.typeCents.checking), href: hashOf({ page: "transactions", params: new URLSearchParams() }) },
    { label: t("home.months_income"), ...known(month.incomeCents), href: rowsHref(from, today, { kind: "income" }) },
    { label: t("home.months_spend"), ...known(month.spendCents), note: previousNote, href: rowsHref(from, today) },
    { label: t("home.tile_difference"), ...(difference === null ? known(null) : { figure: signedMoney(difference), tone: difference < 0 ? ("bad" as const) : ("good" as const) }), href: rowsHref(from, today) },
  ];
  return (
    <Card className="home-tiles" title={monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "").replace(/^./u, (c) => c.toLocaleUpperCase())}>
      <Tiles items={items} />
    </Card>
  );
}
