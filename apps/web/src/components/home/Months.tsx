// Decision: is the household spending more than it earns, month after month
import { MonthBars } from "../../charts/MonthBars.tsx";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { ChartWithTable } from "../table/selection.tsx";
import { Table } from "../table/Table.tsx";
import { type Month, monthColumns } from "../table/month-columns.ts";

/**
 * Tulot ja menot: the income and the spending of the last twelve months as bars with their key, the running month hatched
 * (`overview.months`), and the same months as a table under them. Every figure is a field of the answer.
 */
export function Months({ data, today }: { data: DashboardData; today: string }) {
  const { overview } = data;
  return (
    <Card className="home-months" title={t("home.months_title")}>
      <ChartWithTable
        title={t("table.folded_months")}
        rows={overview.months.length}
        chart={<MonthBars overview={overview} today={today} showUsual={false} />}
        table={<Table<Month> caption={t("rpt.sec_cashflow")} rows={overview.months} rowKey={(m) => m.month} columns={monthColumns(overview.months, today.slice(0, 7))} search={false} />}
      />
    </Card>
  );
}
