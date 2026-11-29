// Decision: which payments leave the accounts in the next 30 days and what the payday leaves
import { answerMoney, dayMonth, rowMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { billsHref, type KnownRunway, RunwayParts } from "./RunwayParts.tsx";

type Row = NonNullable<DashboardData["front"]>["upcoming"]["rows"][number];
type Left = NonNullable<DashboardData["nyt"]>["left"];

/** Why there is no sum left on the payday, in a line's words. */
function leftUnknown(left: Extract<Left, { known: false }>): string {
  if (left.reason === "late") return t("home.tile_late");
  if (left.reason === "no-balance") return t("home.tile_no_balance");
  if (left.reason === "no-card-balance") return t("home.tile_no_card_balance");
  return t("home.tile_no_payday");
}

const columns: Column<Row>[] = [
  { key: "day", label: t("home.days_col_day"), kind: "text", rowHead: true, cell: (r) => dayMonth(r.date) },
  { key: "payee", label: t("home.col_payee"), kind: "text", cell: (r) => (r.source === "income" ? t("home.coming_pay") : r.name) },
  { key: "sum", label: t("home.col_sum"), kind: "money", main: true, precision: "cents", cents: (r) => r.cents },
];

/** The line under the table: what the payday leaves (its parts open under it), or why that is not known. */
function Footer({ data }: { data: DashboardData }) {
  const runway = data.home.runway?.leftOnPayday;
  if (runway?.known) return <PaydayFold runway={runway} />;
  const left = data.nyt?.left;
  return left && !left.known ? <p className="home-detail">{leftUnknown(left)}</p> : null;
}

function PaydayFold({ runway }: { runway: KnownRunway }) {
  const date = dayMonth(runway.payday.date);
  const short = runway.leftCents < 0;
  return (
    <details className={`home-fold${short ? " home-short" : ""}`}>
      <summary>{t(short ? "home.coming_short" : "home.coming_left", { date, sum: answerMoney(Math.abs(runway.leftCents)) })}</summary>
      <RunwayParts runway={runway} date={date} />
    </details>
  );
}

/**
 * Tulossa: the payments of the next 30 days, a card's bill included, with the pay as a row on its day and the payments'
 * sum as the total (`front.upcoming`), then what the payday leaves with its parts as rows in a fold (`home.runway`). Every
 * figure is a field of the answer; nothing is added up here.
 */
export function Upcoming({ data }: { data: DashboardData }) {
  const { front } = data;
  if (!front) return null;
  const { rows, dueCents } = front.upcoming;
  return (
    <Card title={t("home.coming_title")} action={<a data-tile="bills" href={billsHref}>{t("home.payments_all")}</a>} className="home-coming">
      {rows.length > 0 && (
        <Table<Row>
          caption={t("home.coming_title")}
          rows={rows}
          rowKey={(r) => `${r.date}:${r.source}:${r.name}:${r.cents}`}
          columns={columns}
          total={{ label: t("home.coming_total"), cells: { sum: rowMoney(-dueCents) } }}
          toolbar={false}
          search={false}
          csv={false}
          page={8}
        />
      )}
      <Footer data={data} />
    </Card>
  );
}
