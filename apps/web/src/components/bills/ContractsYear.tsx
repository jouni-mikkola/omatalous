/**
 * Decision: which contract or subscription to cancel or put out to tender.
 *
 * What the fixed costs come to in a month and the share of the income, and under it each contract, subscription and loan
 * instalment with its cost a month and a year, the dearest first. The rows, the total and the share are the `fixedCosts`
 * report's own fields; a row opens on its payments of the last twelve months.
 */
import type { ReportsData } from "@banking/core";
import { date, money, percent } from "../../format.ts";
import { t } from "../../text.ts";
import { KeyValue } from "../table/KeyValue.tsx";
import { type Column, Table } from "../table/Table.tsx";

type FixedCosts = ReportsData["fixedCosts"];
type Row = FixedCosts["rows"][number];

export function ContractsYear({ fixed }: { fixed: FixedCosts }) {
  if (fixed.rows.length === 0) return null;
  const columns: Column<Row>[] = [
    { key: "name", label: t("bills.year_name"), kind: "text", rowHead: true, cell: (r) => r.merchant },
    { key: "month", label: t("bills.year_month"), kind: "money", precision: "euros", cents: (r) => r.monthlyCents },
    { key: "year", label: t("bills.per_year"), kind: "money", main: true, precision: "euros", cents: (r) => r.yearlyCents },
  ];
  return (
    <section className="card span-12" id="sopimukset" aria-labelledby="contracts-year-h">
      <h2 id="contracts-year-h">
        {fixed.fixedShare === null
          ? t("bills.year_sentence", { sum: money(fixed.monthlyCents) })
          : t("bills.year_sentence_share", { sum: money(fixed.monthlyCents), share: percent(fixed.fixedShare) })}
      </h2>
      {fixed.fixedShare !== null && <p className="small muted">{fixed.fixedShareLabel}</p>}
      <Table<Row>
        caption={t("bills.year_title")}
        rows={fixed.rows}
        rowKey={(r) => r.id}
        columns={columns}
        total={{ label: t("rpt.total"), cells: { month: money(fixed.monthlyCents), year: money(fixed.yearlyCents) } }}
        drill={(r) => (r.payments.length === 0 ? null : <KeyValue items={r.payments.map((p) => [date(p.date), money(p.amountCents)] as const)} />)}
        drillLabel={(r) => t("bills.details", { name: r.merchant })}
        search={false}
        csv={false}
        toolbar={false}
      />
    </section>
  );
}
