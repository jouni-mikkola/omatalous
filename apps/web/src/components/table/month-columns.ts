import { monthName } from "../../month-name.ts";
import { spentLabel, t } from "../../text.ts";
import type { ReportsData } from "../../types.ts";
import type { Column } from "./Table.tsx";

export type Month = ReportsData["cashflowMonths"]["months"][number];

/** The columns of the table of months: the month, its income and its spending. Shared by Tulot ja menot and the front page's chart. */
export function monthColumns(months: readonly Month[], running: string | null): Column<Month>[] {
  return [
    { key: "month", label: t("rpt.month"), kind: "text", rowHead: true, cell: (m) => monthName({ ...m, unknown: m.incomeCents === null && m.spendCents === null }, running) },
    { key: "income", label: t("home.months_income"), kind: "money", precision: "euros", cents: (m) => m.incomeCents },
    { key: "spend", label: spentLabel(months.some((m) => m.fromSavingsCents)), kind: "money", main: true, precision: "euros", cents: (m) => m.spendCents },
  ];
}
