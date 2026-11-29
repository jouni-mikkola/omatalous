// Decision: whether the accounts did what the household expects, and which row to open
import { dayMonth } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { MerchantAvatar } from "../MerchantAvatar.tsx";
import { Dot } from "./Dot.tsx";

type Row = NonNullable<DashboardData["front"]>["latest"][number];

const rowsHref = hashOf({ page: "transactions", params: new URLSearchParams() });

const columns: Column<Row>[] = [
  { key: "day", label: t("home.days_col_day"), kind: "text", rowHead: true, cell: (r) => dayMonth(r.date) },
  { key: "payee", label: t("home.col_payee"), kind: "text", csv: (r) => r.name, cell: (r) => <span className="home-payee"><MerchantAvatar name={r.name} size="s" />{r.name}</span> },
  { key: "category", label: t("rpt.category"), kind: "text", phone: "hide", csv: (r) => r.category, cell: (r) => <><Dot name={r.category} />{r.category}</> },
  { key: "sum", label: t("home.col_sum"), kind: "money", main: true, precision: "cents", cents: (r) => r.cents },
];

/** Viimeisimmät tapahtumat: the six latest booked rows that are no transfer, newest first (`front.latest`), and the way to all of them. */
export function Latest({ data }: { data: DashboardData }) {
  const rows = data.front?.latest ?? [];
  if (rows.length === 0) return null;
  return (
    <Card className="home-latest" title={t("home.latest_title")} action={<a href={rowsHref}>{t("home.latest_all")}</a>}>
      <Table<Row> caption={t("home.latest_title")} rows={rows} rowKey={(r) => r.id} columns={columns} toolbar={false} search={false} csv={false} />
    </Card>
  );
}
