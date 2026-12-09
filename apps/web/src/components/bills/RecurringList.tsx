/**
 * Decision: which recurring bill or subscription costs more than it did, so the household cancels it or puts it out to tender.
 *
 * Each recurring bill, subscription and contract that still runs: the usual charge, the last one with a chip when it
 * differs, how often it comes, the next day and the payments of the last twelve months as a line. The charges and days
 * are the series' own (`/api/recurring`); the line is the payments of the `fixedCosts` report, a month at a time.
 */
import { addMonthsToDate } from "@banking/core";
import type { ReportsData } from "../../types.ts";
import { answerMoney, date, percent } from "../../format.ts";
import { t } from "../../text.ts";
import { type Column, Table } from "../table/Table.tsx";
import { DeltaChip, MarkCell, SparkCell } from "../table/Cells.tsx";
import type { Item } from "./items.ts";
import "../../styles/bills-recurring.css";

type Row = Item & { series: NonNullable<Item["series"]> };

const MONTHS = 12;
/** A last charge within this share of the usual one is no change worth a chip. */
const MIN_CHANGE = 0.03;

/** The calendar months of the line, oldest first, ending in today's month. */
function lineMonths(today: string): string[] {
  const first = `${today.slice(0, 7)}-01`;
  return Array.from({ length: MONTHS }, (_, i) => addMonthsToDate(first, i - (MONTHS - 1)).slice(0, 7));
}

export function RecurringList({ items, fixed, today }: { items: readonly Item[]; fixed: ReportsData["fixedCosts"]; today: string }) {
  const rows = items.filter((i): i is Row => i.series !== undefined && !i.ended && (i.kind === "bill" || i.kind === "subscription" || i.kind === "contract"));
  if (rows.length === 0) return null;
  const months = lineMonths(today);
  const paymentsOf = new Map(fixed.rows.map((r) => [r.id, r.payments]));
  // one shared height scale so a line reads the same in every row
  const line = (r: Row): (number | null)[] | null => {
    const payments = paymentsOf.get(r.series.id);
    if (!payments || payments.length === 0) return null;
    const sums = new Map<string, number>();
    for (const p of payments) sums.set(p.date.slice(0, 7), (sums.get(p.date.slice(0, 7)) ?? 0) + p.amountCents);
    return months.map((m) => sums.get(m) ?? null);
  };
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: t("bills.payee"),
      kind: "text",
      rowHead: true,
      cell: (r) => (
        <MarkCell name={r.name}>
          <span className="rec-name">{r.name}</span>
          {r.kind === "subscription" && <span className="rec-chip">{t("bills.chip_sub")}</span>}
          {r.series.priceChange && r.series.priceChange.toCents > r.series.priceChange.fromCents && <span className="rec-chip rec-chip-rise">{t("bills.chip_rise")}</span>}
        </MarkCell>
      ),
    },
    { key: "usual", label: t("kind.usual"), kind: "money", precision: "euros", cents: (r) => r.series.typicalAmountCents },
    {
      key: "last",
      label: t("bills.last"),
      kind: "money",
      main: true,
      cell: (r) => {
        // the last charge against the usual one, as a share: no sum of money is made here
        const change = r.series.typicalAmountCents > 0 ? r.series.lastAmountCents / r.series.typicalAmountCents - 1 : 0;
        return (
          <span className="rec-last">
            {answerMoney(r.series.lastAmountCents)}
            {Math.abs(change) >= MIN_CHANGE && <DeltaChip delta={change} text={`${change > 0 ? "+" : ""}${percent(change)}`} meaning="spend" />}
          </span>
        );
      },
      csv: (r) => r.series.lastAmountCents / 100,
    },
    { key: "cadence", label: t("bills.frequency"), kind: "text", cell: (r) => (r.series.cadence ? t(`cadence.${r.series.cadence}`) : "–"), phone: "hide" },
    { key: "next", label: t("bills.next"), kind: "date", cell: (r) => date(r.next, today), phone: "hide" },
    {
      key: "spark",
      label: t("bills.spark_head"),
      kind: "text",
      csv: false,
      phone: "hide",
      cell: (r) => {
        const values = line(r);
        return values ? <SparkCell values={values} usual={r.series.cadence === "monthly" ? r.series.typicalAmountCents : null} label={t("bills.spark_label", { name: r.name })} width={96} /> : null;
      },
    },
  ];
  return (
    <section className="card span-12 rec-card" id="sopimukset" aria-labelledby="recurring-h">
      <h2 id="recurring-h">{t("bills.recurring_title")}</h2>
      <Table<Row> className="rec-table" caption={t("bills.recurring_title")} rows={rows} rowKey={(r) => r.key} columns={columns} search={false} csv={false} toolbar={false} />
    </section>
  );
}
