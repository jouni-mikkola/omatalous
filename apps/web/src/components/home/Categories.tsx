// Decision: what the month's money has gone on so far, and which category to look at first
import { monthLong } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { Dot } from "./Dot.tsx";

type Category = DashboardData["top"]["rows"][number];

const spendingHref = hashOf({ page: "reports", params: new URLSearchParams({ q: "menot" }) });

const columns: Column<Category>[] = [
  { key: "category", label: t("rpt.category"), kind: "text", rowHead: true, csv: (c) => c.label, cell: (c) => <><Dot name={c.label} />{c.label}</> },
  { key: "cents", label: t("home.month_so_far"), kind: "money", main: true, precision: "euros", cents: (c) => c.cents, bar: { tone: "spending", value: (c) => c.barShare, max: 1 } },
];

/**
 * Menot kategorioittain: the largest categories of the running month so far, each with its bar and its sum (`top`, the
 * same rows the spending report starts from), and a link to that report. Nothing is added up here.
 */
export function Categories({ data, today }: { data: DashboardData; today: string }) {
  if (data.top.rows.length === 0) return null;
  const title = t("home.categories_title", { month: monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "") });
  return (
    <Card className="home-categories" title={title} action={<a href={spendingHref}>{t("home.categories_link")}</a>}>
      <Table<Category> caption={title} rows={data.top.rows} rowKey={(c) => c.category} columns={columns} toolbar={false} search={false} csv={false} />
    </Card>
  );
}
