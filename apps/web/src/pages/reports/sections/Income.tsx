// Decision: whether the income holds: from which kind of income, which payer and which payments the money of the period came
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { query } from "../../../api.ts";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { date, money, percent } from "../../../format.ts";
import { ShareBar } from "../Bento.tsx";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { t } from "../../../text.ts";

type Report = ReportsData["income"];
type Row = Report["types"][number];
type Payer = Row["payers"][number];
type Payment = Payer["rows"][number];

/** One payment in Tapahtumat: its day and the payer's name. The list there holds every row of that name on the day. */
const paymentHref = (payer: string, day: string): string => `#/transactions${query({ merchant: payer, from: day, to: day })}`;

/**
 * Under a payer: the payments the sum is made of, as core counted them. Tapahtumat cannot list them by a filter (a
 * name pays and is paid, and one payment can be split between two kinds), so they are listed here and each opens its day.
 */
function Payments({ payer }: { payer: Payer }) {
  const columns: Column<Payment>[] = [
    { key: "day", label: t("ui.day"), kind: "text", rowHead: true, cell: (p) => <a href={paymentHref(payer.payer, p.date)}>{date(p.date)}</a> },
    { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "cents", cents: (p) => p.amountCents },
  ];
  return <Table<Payment> caption={t("rpt.in_payments", { payer: payer.payer })} rows={payer.rows} rowKey={(p) => `${p.id}:${p.amountCents}`} columns={columns} toolbar={false} csv={false} />;
}

/** Under a kind of income: who paid it. The payers add up to the kind, and a payer opens its payments. */
function Payers({ row }: { row: Row }) {
  const columns: Column<Payer>[] = [
    { key: "payer", label: t("rpt.in_payer"), kind: "text", rowHead: true, cell: (p) => p.payer },
    { key: "count", label: t("rpt.in_payment_count"), kind: "count", cell: (p) => p.payments },
    { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "cents", cents: (p) => p.totalCents },
  ];
  return <Table<Payer> caption={t("rpt.in_payers", { label: row.label })} rows={row.payers} rowKey={(p) => p.payer} columns={columns} drill={(p) => <Payments payer={p} />} drillLabel={(p) => p.payer} toolbar={false} csv={false} />;
}

function Income({ ctx }: SectionProps) {
  const r = ctx.data.income;
  const columns: Column<Row>[] = [
    { key: "type", label: t("rpt.in_type"), kind: "text", rowHead: true, cell: (ty) => ty.label },
    { key: "share", label: t("rpt.fd_share"), kind: "share", className: () => "in-share-bar", cell: (ty) => percent(ty.shareOfAll), bar: { tone: "income", value: (ty) => ty.shareOfAll, max: 1 } },
    { key: "total", label: t("rpt.total"), kind: "money", main: true, precision: "cents", cents: (ty) => ty.totalCents },
  ];
  return (
    <ReportPanel id={section.id} title={section.title}>
      <ChartWithTable
        chart={<ShareBar items={r.types.map((ty, i) => ({ key: ty.type, label: ty.label, tint: Math.min(i + 1, 7), share: ty.shareOfAll, figure: money(ty.totalCents, false) }))} income />}
        table={
          <Table<Row>
            caption={t("rpt.in_types")}
            className="in-types"
            rows={r.types}
            rowKey={(ty) => ty.type}
            columns={columns}
            drill={(ty) => <Payers row={ty} />}
            drillLabel={(ty) => ty.label}
            search={false}
            toolbar={false}
            csv={false}
          />
        }
      />
    </ReportPanel>
  );
}

export const section: ReportSection = {
  id: "tulot",
  get title() {
    return t("rpt.in_types");
  },
  order: 20,
  page: "reports",
  reports: ["income"],
  // a period with no money in has nothing to list
  visible: (ctx) => (ctx.data.income?.types.length ?? 0) > 0,
  open: true,
  Component: Income,
};
