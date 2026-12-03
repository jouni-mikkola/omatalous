// Decision: which payments leave the accounts in the next 30 days and what the payday leaves
import { answerMoney, dayHeading, dayMonth, rowMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { Figure } from "../Figure.tsx";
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

/** The day is written on the first row of its day only, as one short line, so a day of many payments reads as one block. */
const columnsOf = (first: ReadonlySet<Row>, today: string): Column<Row>[] => [
  {
    key: "day",
    label: t("home.days_col_day"),
    kind: "text",
    // an empty cell, so a row turned into a block shows no bare label; the payee cell tells the day to a screen reader
    cell: (r) => (first.has(r) ? <time className="home-day" dateTime={r.date}>{dayHeading(r.date, today)}</time> : null),
  },
  {
    key: "payee",
    label: t("home.col_payee"),
    kind: "text",
    rowHead: true,
    cell: (r) => (
      <>
        {r.source === "income" ? t("home.coming_pay") : r.name}
        {!first.has(r) && <span className="sr-only">{`, ${dayMonth(r.date)}`}</span>}
      </>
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
  return <p className="home-detail">{leftUnknown(left)}</p>;
}

/** The pay, the payments from its day on and what they leave of it, as three figures over the list. */
function PayBlock({ payday }: { payday: NonNullable<NonNullable<DashboardData["front"]>["upcoming"]["payday"]> }) {
  return (
    <dl className="home-payday">
      <div>
        <dt>{t("home.payday_pay", { date: dayMonth(payday.date) })}</dt>
        <dd className="home-pay-sum"><Figure text={rowMoney(payday.payCents)} size="m" /></dd>
      </div>
      <div>
        <dt>{t("home.payday_bills")}</dt>
        <dd><Figure text={rowMoney(-payday.billsCents)} size="m" /></dd>
      </div>
      <div data-row="left" className={payday.leftCents < 0 ? "home-short" : undefined}>
        <dt>{t("home.payday_left")}</dt>
        <dd><Figure text={rowMoney(payday.leftCents)} size="m" /></dd>
      </div>
    </dl>
  );
}

/** A list that runs short only because the everyday spending is expected on the checking accounts while a card is in use: told as the two figures, not as a shortfall. */
function cardCovers(runway: KnownRunway): boolean {
  const { parts } = runway;
  // the sum is its parts, so a sum no lower than the accounts' own everyday spending means the balance holds every payment before
  // the payday, a card's bill and the purchases it holds included (`billedCents` leaves the accounts and stays a shortfall)
  return runway.leftCents < 0 && runway.leftCents >= -runway.everydayCents && (parts.cardBills.count > 0 || parts.pacedCards.count > 0 || parts.laterCards.count > 0);
}

/** The sum left on a payday in a line's words; a shortfall under 50 cents is told to the cent so it never reads as 0 €. */
function leftLine(leftCents: number, paydayDate: string): string {
  const short = leftCents < 0;
  const sum = short && -leftCents < 50 ? rowMoney(-leftCents) : answerMoney(Math.abs(leftCents));
  return t(short ? "home.coming_short" : "home.coming_left", { date: dayMonth(paydayDate), sum });
}

function PaydayFold({ runway }: { runway: KnownRunway }) {
  const date = dayMonth(runway.payday.date);
  const covered = cardCovers(runway);
  const short = runway.leftCents < 0 && !covered;
  const line = covered ? t("home.coming_card", { date, spend: answerMoney(-runway.parts.spending.cents), balance: answerMoney(runway.parts.balanceCents) }) : leftLine(runway.leftCents, runway.payday.date);
  return (
    <details className={`home-fold home-callout${short ? " home-short" : covered ? " home-plain" : ""}`}>
      <summary>{line}</summary>
      <RunwayParts runway={runway} date={date} />
    </details>
  );
}

/**
 * Tulossa: the payments of the next 30 days, a card's bill included, with the pay as a row on its day and the payments'
 * sum as the total (`front.upcoming`), then what the payday leaves with its parts as rows in a fold (`home.runway`). Every
 * figure is a field of the answer; nothing is added up here.
 */
export function Upcoming({ data, today }: { data: DashboardData; today: string }) {
  const { front } = data;
  if (!front) return null;
  const { rows, dueCents, payday } = front.upcoming;
  // two payments of one sum to one payee on one day are two rows, so the place in the list is part of the key
  const keys = new Map(rows.map((r, i) => [r, `${i}:${r.date}:${r.source}:${r.name}:${r.cents}`]));
  return (
    <Card title={t("home.coming_title")} action={<a data-tile="bills" href={billsHref}>{t("home.payments_all")}</a>} className="home-coming">
      {payday && <PayBlock payday={payday} />}
      {rows.length > 0 && (
        <Table<Row>
          caption={t("home.coming_title")}
          rows={rows}
          rowKey={(r) => keys.get(r) ?? ""}
          columns={columnsOf(new Set(rows.filter((r, i) => rows[i - 1]?.date !== r.date)), today)}
          page={8}
          total={{ label: t("home.coming_total"), cells: { sum: rowMoney(-dueCents) } }}
          toolbar={false}
          search={false}
          csv={false}
        />
      )}
      <Footer data={data} />
    </Card>
  );
}
