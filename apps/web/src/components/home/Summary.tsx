// Decision: how the month stands against its usual course and against last month by the same day
import { answerMoney, dateRange } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";
import { type Column, Table } from "../table/Table.tsx";

type Data = DashboardData & { nyt: NonNullable<DashboardData["nyt"]> };
type Category = DashboardData["top"]["rows"][number];

/** The month's spending against its usual level to the same day. */
function usualLine(pace: Data["home"]["pace"]): string | null {
  if (!pace) return null;
  const diff = answerMoney(Math.abs(pace.diffCents));
  if (pace.position === "above") return t("home.tile_spent_above", { sum: diff });
  if (pace.position === "below") return t("home.tile_spent_below", { sum: diff });
  return t("home.tile_spent_within", { sum: answerMoney(pace.expectedCents) });
}

/** Last month's spending by the same day, or all of it when its day of the month is not today's (it is shorter, or today is its last day). */
function previousLine(data: Data, today: string): string | null {
  const { previous } = data.pace;
  if (!previous) return null;
  return t(previous.day === Number(today.slice(8)) ? "home.fig_previous" : "home.tile_spent_previous_whole", { sum: answerMoney(previous.toToday) });
}

/**
 * Tämä kuukausi: Tulot, Menot and Käteen jäi of the running month. Menot has the usual level to this day, last month's
 * spending by the same day and the month's end as the pace gives it; under the figures stand the largest categories against
 * last month's same days. The figures are `totals`, `overview`, `pace` and `home.pace` of the dashboard answer, the same
 * period and calculation as the chart of the months, so nothing is added up here.
 */
export function Summary({ data, today }: { data: Data; today: string }) {
  const to = today < data.range.to ? today : data.range.to;
  const end = data.home.pace?.end;
  // the chart's figures (Tulot, Menot of the running month), so the page tells one sum for each
  const spentCents = data.overview.months.at(-1)?.spendCents ?? data.nyt.pace.spentCents;
  const items = [
    { id: "income", label: t("home.months_income"), cents: data.overview.income.cents, lines: [] },
    { id: "spent", label: t("home.fig_spent"), cents: spentCents, lines: [usualLine(data.home.pace), previousLine(data, today), end ? t("home.month_end", { sum: answerMoney(end.pointCents) }) : null] },
    { id: "result", label: t("home.fig_result"), cents: data.totals.leftCents, lines: [] },
  ];
  const columns: Column<Category>[] = [
    { key: "category", label: t("rpt.category"), kind: "text", rowHead: true, cell: (c) => c.label },
    { key: "cents", label: t("home.month_so_far"), kind: "money", main: true, precision: "euros", cents: (c) => c.cents },
    { key: "previous", label: t("home.month_previous"), kind: "money", precision: "euros", cents: (c) => c.previousCents },
  ];
  return (
    <section className="card home-summary" aria-labelledby="home-summary-h">
      <div className="home-period">
        <h2 id="home-summary-h">{t("home.month_title")}</h2>
        <span className="home-range num">{dateRange(data.range.from, to, today)}</span>
      </div>
      <ul className="home-figs">
        {items.map((item) => (
          <li key={item.id} data-fig={item.id} className={item.id === "result" && item.cents < 0 ? "home-short" : undefined}>
            <span className="home-fig-label">{item.label}</span>
            <Figure text={answerMoney(item.cents)} size="l" />
            <span className="home-fig-notes">
              {item.lines.map((line) => line && <span key={line} className="home-fig-line">{line}</span>)}
            </span>
          </li>
        ))}
      </ul>
      {data.top.rows.length > 0 && <Table<Category> caption={t("home.month_categories")} rows={data.top.rows} rowKey={(c) => c.category} columns={columns} search={false} />}
    </section>
  );
}
