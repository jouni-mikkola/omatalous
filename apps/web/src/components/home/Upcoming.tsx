// Decision: which payments leave the accounts in the next 30 days and what the payday leaves
import { answerMoney, dayMonth, monthTick, rowMoney } from "../../format.ts";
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
  {
    key: "day",
    label: t("home.days_col_day"),
    kind: "text",
    rowHead: true,
    csv: (r) => dayMonth(r.date),
    cell: (r) => (
      <time className="home-date" dateTime={r.date}>
        <b>{Number(r.date.slice(8))}</b>
        <span>{monthTick(Number(r.date.slice(5, 7)))}</span>
      </time>
    ),
  },
  {
    key: "payee",
    label: t("home.col_payee"),
    kind: "text",
    cell: (r) =>
      r.source === "income" ? (
        <>
          {t("home.coming_pay")} <span className="home-badge">{t("home.coming_income")}</span>
        </>
      ) : (
        r.name
      ),
  },
  { key: "sum", label: t("home.col_sum"), kind: "money", main: true, precision: "cents", cents: (r) => r.cents, className: (r) => (r.source === "income" ? "home-pay-sum" : undefined) },
];

/** The line under the table: what the payday leaves (its parts open under it), or why that is not known. */
function Footer({ data }: { data: DashboardData }) {
  const runway = data.home.runway?.leftOnPayday;
  if (runway?.known) return <PaydayFold runway={runway} />;
  const left = data.nyt?.left;
  if (!left) return null;
  // no range (a short history, a card connected later) but Käytettävissä is known: the sum left without the everyday spending
  if (left.known) return <p className={`home-detail home-callout${left.leftCents < 0 ? " home-short" : ""}`}>{leftLine(left.leftCents, left.payday.date)}</p>;
  return <p className="home-detail home-callout">{leftUnknown(left)}</p>;
}

/** The sum left on a payday in a line's words; a shortfall under 50 cents is told to the cent so it never reads as 0 €. */
function leftLine(leftCents: number, paydayDate: string): string {
  const short = leftCents < 0;
  const sum = short && -leftCents < 50 ? rowMoney(-leftCents) : answerMoney(Math.abs(leftCents));
  return t(short ? "home.coming_short" : "home.coming_left", { date: dayMonth(paydayDate), sum });
}

function PaydayFold({ runway }: { runway: KnownRunway }) {
  const date = dayMonth(runway.payday.date);
  const short = runway.leftCents < 0;
  return (
    <details className={`home-fold home-callout${short ? " home-short" : ""}`}>
      <summary>{leftLine(runway.leftCents, runway.payday.date)}</summary>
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
  // two payments of one sum to one payee on one day are two rows, so the place in the list is part of the key
  const keys = new Map(rows.map((r, i) => [r, `${i}:${r.date}:${r.source}:${r.name}:${r.cents}`]));
  return (
    <Card title={t("home.coming_title")} action={<a data-tile="bills" href={billsHref}>{t("home.payments_all")}</a>} className="home-coming">
      {rows.length > 0 && (
        <Table<Row>
          caption={t("home.coming_title")}
          rows={rows}
          rowKey={(r) => keys.get(r) ?? ""}
          rowClassName={(r) => (r.source === "income" ? "home-pay" : undefined)}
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
