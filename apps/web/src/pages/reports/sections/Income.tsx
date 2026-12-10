// Decision: whether the income holds: from which kind of income, which payer and which payments the money of the period came
import { type Column, Table } from "../../../components/table/Table.tsx";
import { query } from "../../../api.ts";
import { date, dateRange, monthLong, percent } from "../../../format.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { t } from "../../../text.ts";
import "../../../styles/report-months.css";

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
    // a travel or expense claim names the days it is for: the trip, beside the day the employer paid
    ...(payer.rows.some((p) => p.period) ? [{ key: "period", label: t("rpt.in_claim_days"), kind: "text", cell: (p) => (p.period ? dateRange(p.period.from, p.period.to) : "") } satisfies Column<Payment>] : []),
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
  // the types add up the rows of every month in the period, a month in progress too, which the other figures of the page leave out
  const incomplete = r.months.filter((m) => !m.complete && m.totalCents !== null).map((m) => monthLong(m.month).replace(/ \d{4}$/, ""));
  const columns: Column<Row>[] = [
    { key: "type", label: t("rpt.in_type"), kind: "text", rowHead: true, cell: (ty) => ty.label },
    { key: "share", label: t("rpt.fd_share"), kind: "share", className: () => "in-share-bar", cell: (ty) => percent(ty.shareOfAll), bar: { tone: "income", value: (ty) => ty.shareOfAll, max: 1 } },
    { key: "total", label: t("rpt.total"), kind: "money", main: true, precision: "cents", cents: (ty) => ty.totalCents },
  ];
  return (
    <section className="ms-list" id={section.id} aria-labelledby={`${section.id}-h`}>
      <h3 className="ms-list-title" id={`${section.id}-h`}>
        {section.title}
      </h3>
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
      {incomplete.length > 0 && <p className="muted small">{t("rpt.in_types_incomplete", { months: incomplete.join(", ") })}</p>}
    </section>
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
