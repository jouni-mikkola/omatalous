// Decision: is this month's spending on its usual course, and which categories take the money
import { answerMoney, monthLong } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { type Column, Table } from "../table/Table.tsx";
import { Tiles } from "../Tiles.tsx";

type Row = DashboardData["overview"]["categories"]["rows"][number];

/** The month's sums and its top categories, each against its usual month, or against the same days of last month where no usual is known. */
export function MonthSoFar({ data, today }: { data: DashboardData; today: string }) {
  const { overview } = data;
  const { rows, totalCents } = overview.categories;
  const month = today.slice(0, 7);
  const name = monthLong(month);
  const title = t("home.so_far_title", { month: name.charAt(0).toUpperCase() + name.slice(1) });
  const href = hashOf({ page: "transactions", params: new URLSearchParams({ from: `${month}-01`, to: today }) });
  const previous = (row: Row) => (data.comparable ? data.categories.find((c) => c.category === row.category)?.previousCents : undefined);
  const columns: Column<Row>[] = [
    { key: "category", label: t("home.so_far_category"), kind: "text", rowHead: true, cell: (r) => r.label },
    { key: "cents", label: t("home.so_far_sum"), kind: "money", main: true, precision: "euros", cents: (r) => r.cents },
    {
      key: "against",
      label: t("home.so_far_against"),
      kind: "text",
      cell: (r) => {
        if (r.usualCents !== null) return t("home.so_far_usual", { sum: answerMoney(r.usualCents) });
        const last = previous(r);
        return last === undefined ? "–" : t("home.so_far_last", { sum: answerMoney(last) });
      },
    },
  ];
  return (
    <section className="card home-econ" aria-labelledby="home-so-far-h">
      <h2 id="home-so-far-h">{title}</h2>
      <Tiles
        items={[
          { label: t("home.months_income"), figure: answerMoney(overview.income.cents) },
          { label: t("home.months_spend"), figure: answerMoney(totalCents), ...(overview.usualSpendCents !== null ? { note: t("home.so_far_usual", { sum: answerMoney(overview.usualSpendCents) }) } : {}) },
        ]}
      />
      {rows.length > 0 && <Table<Row> caption={title} rows={rows} rowKey={(r) => r.category} columns={columns} search={false} />}
      <a className="home-econ-link" href={href}>
        {t("nav.transactions")}
      </a>
    </section>
  );
}
