/**
 * Decision: which recurring bill or subscription costs more than it did, so the household cancels it or puts it out to tender.
 *
 * The one list of Laskut: each bill, subscription, contract and saving that still runs, and the bills typed in. The usual charge,
 * the last one with a chip when it differs, how often it comes, the next day and the payments of the last twelve months as a line.
 * A bill that did not come says so. A row opens to its history and its one action: the mark that ends a subscription with its
 * undo, or the removal of a bill typed in or one that was never a bill. What has ended waits in a folded group. The charges and
 * days are the series' own (`/api/recurring`); the line is the payments of the `fixedCosts` report, a month at a time.
 */
import { addMonthsToDate } from "@banking/core";
import { useState } from "react";
import { api } from "../../api.ts";
import { answerMoney, date, money, percent, seriesName } from "../../format.ts";
import { t } from "../../text.ts";
import type { Recurring as Series, ReportsData, Scope } from "../../types.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { DeltaChip, MarkCell, SparkCell } from "../table/Cells.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { Notice } from "../ui/Notice.tsx";
import { cadenceLabel } from "./BillForm.tsx";
import type { Calendar } from "./calendar-rows.ts";
import { type Item, wrongBillSubject } from "./items.ts";
import { frequency, type MarkControls, RecurringDrill } from "./RecurringDrill.tsx";
import "../../styles/bills-recurring.css";

const MONTHS = 12;
/** A last charge within this share of the usual one is no change worth a chip. */
const MIN_CHANGE = 0.03;
const ENDED_GROUP = "ended";

/** The calendar months of the line, oldest first, ending in today's month. */
function lineMonths(today: string): string[] {
  const first = `${today.slice(0, 7)}-01`;
  return Array.from({ length: MONTHS }, (_, i) => addMonthsToDate(first, i - (MONTHS - 1)).slice(0, 7));
}

export function RecurringList({
  items,
  calendar,
  fixed,
  today,
  controls,
  scope,
  onRemoved,
}: {
  items: readonly Item[];
  calendar: Calendar;
  fixed: ReportsData["fixedCosts"];
  today: string;
  controls: MarkControls;
  scope: Scope;
  /** A bill typed in or a found one was removed: the page reads its answers again. */
  onRemoved: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [endedOpen, setEndedOpen] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  /** A found bill asked about: the series and the name the question says. */
  const [wrong, setWrong] = useState<{ series: Series; name: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (items.length === 0) return null;

  const months = lineMonths(today);
  const paymentsOf = new Map(fixed.rows.map((r) => [r.id, r.payments]));
  // the payment of a saved loan is the loan's, which Varat ja velat keeps: no bill to take off the list
  const loanSeries = new Set(calendar.months.flatMap((m) => m.rows.filter((r) => r.kind === "loan" || r.loanSeries === true).flatMap((r) => (r.seriesId ? [r.seriesId] : []))));
  const listed = items.flatMap((i) => (i.series ? [i.series.id] : []));
  const nameOf = (i: Item) => (i.series ? (seriesName(i.series.id, i.series.typicalAmountCents, listed) ?? i.name) : i.name);
  const live = items.filter((i) => !i.ended);
  const ended = items.filter((i) => i.ended);

  const line = (r: Item): (number | null)[] | null => {
    const payments = r.series ? paymentsOf.get(r.series.id) : undefined;
    if (!payments || payments.length === 0) return null;
    const sums = new Map<string, number>();
    for (const p of payments) sums.set(p.date.slice(0, 7), (sums.get(p.date.slice(0, 7)) ?? 0) + p.amountCents);
    return months.map((m) => sums.get(m) ?? null);
  };

  const remove = async (id: string) => {
    setRemoving(null);
    setError(null);
    try {
      await api(`/api/expected-bills/${encodeURIComponent(id)}`, { method: "DELETE" });
      onRemoved();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const markWrong = async ({ series }: { series: Series }) => {
    setWrong(null);
    setError(null);
    try {
      await api("/api/marks", { method: "PUT", body: { subject: wrongBillSubject(series), mark: "dismissed" } });
      setOpen(null);
      onRemoved();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  // a subscription just marked as stopped lands in the group of what has ended, opened, so its undo is in sight
  const marking: MarkControls = {
    ...controls,
    set: (s, mark) => {
      controls.set(s, mark);
      setEndedOpen(true);
      setOpen(s.id);
    },
    // an undone row goes back among the live ones closed, as it was before it was marked
    clear: (mark) => {
      controls.clear(mark);
      setOpen(null);
    },
  };

  const columns: Column<Item>[] = [
    {
      key: "name",
      label: t("bills.payee"),
      kind: "text",
      rowHead: true,
      cell: (r) => (
        <MarkCell name={nameOf(r)}>
          <span className="rec-name sub-merchant">{nameOf(r)}</span>
          {r.kind === "subscription" && <span className="rec-chip">{t("bills.chip_sub")}</span>}
          {r.series?.priceChange && r.series.priceChange.toCents > r.series.priceChange.fromCents && <span className="rec-chip rec-chip-rise">{t("bills.chip_rise")}</span>}
          {r.missed && <span className="rec-chip rec-chip-rise">{t("bills.status_missed")}</span>}
        </MarkCell>
      ),
    },
    { key: "usual", label: t("kind.usual"), kind: "money", precision: "euros", cents: (r) => r.series?.typicalAmountCents ?? r.cents, phone: "hide" },
    {
      key: "last",
      label: t("bills.last"),
      kind: "money",
      main: true,
      cell: (r) => {
        const s = r.series;
        if (!s) return "–";
        // the last charge against the usual one, as a share: no sum of money is made here
        const change = s.typicalAmountCents > 0 ? s.lastAmountCents / s.typicalAmountCents - 1 : 0;
        return (
          <span className="rec-last">
            {answerMoney(s.lastAmountCents)}
            {Math.abs(change) >= MIN_CHANGE && <DeltaChip delta={change} text={`${change > 0 ? "+" : ""}${percent(change)}`} meaning="spend" />}
          </span>
        );
      },
      csv: (r) => (r.series ? r.series.lastAmountCents / 100 : ""),
    },
    { key: "cadence", label: t("bills.frequency"), kind: "text", cell: (r) => (r.series ? frequency(r.series) : r.typed ? cadenceLabel(r.typed.cadence) : "–"), phone: "hide" },
    {
      key: "next",
      label: t("bills.next"),
      kind: "date",
      cell: (r) => (r.ended && r.series ? `${t("bills.contract.ended")} ${date(r.series.lastDate, today)}` : r.next ? date(r.next, today) : "–"),
      phone: "hide",
    },
    {
      key: "spark",
      label: t("bills.spark_head"),
      kind: "text",
      csv: false,
      phone: "hide",
      cell: (r) => {
        const values = line(r);
        return values && r.series ? <SparkCell values={values} usual={r.series.cadence === "monthly" ? r.series.typicalAmountCents : null} label={t("bills.spark_label", { name: r.name })} width={96} /> : null;
      },
    },
  ];
  const groups = ended.length
    ? [
        { key: "live", rows: live },
        {
          key: ENDED_GROUP,
          title: (
            <button type="button" className="bill-month" aria-expanded={endedOpen} onClick={() => setEndedOpen(!endedOpen)}>
              <span aria-hidden="true">{endedOpen ? "▾" : "▸"}</span>
              {`${t("bills.ended")} ${ended.length}`}
            </button>
          ),
          rows: endedOpen ? ended : [],
        },
      ]
    : undefined;
  return (
    <section className="card span-12 rec-card" id="laskut-taulukko" aria-labelledby="recurring-h">
      <h2 id="recurring-h">{t("bills.title")}</h2>
      {error && <Notice tone="error">{error}</Notice>}
      <Table<Item>
        className="rec-table"
        caption={t("bills.title")}
        rows={groups ? groups.flatMap((g) => g.rows) : live}
        rowKey={(r) => r.key}
        columns={columns}
        groups={groups}
        rowClassName={(r) => (r.ended ? "sub-stopped" : undefined)}
        search={false}
        csv={false}
        toolbar={false}
        open={open}
        onOpen={setOpen}
        drill={(r) => <RecurringDrill item={r} name={nameOf(r)} controls={marking} scope={scope} loanPays={r.series ? loanSeries.has(r.series.id) : false} onRemove={(b) => setRemoving({ id: b.id, name: b.name })} onWrong={(series) => setWrong({ series, name: nameOf(r) })} />}
        drillLabel={(r) => t("bills.details", { name: nameOf(r) })}
      />
      {calendar.subscriptionsMonthlyCents > 0 && <p className="muted small bill-subscriptions">{t("bills.subscriptions_total", { month: money(calendar.subscriptionsMonthlyCents), year: money(calendar.subscriptionsYearCents) })}</p>}
      {removing && <ConfirmDialog title={t("bills.remove_ask", { name: removing.name })} confirmLabel={t("bills.remove")} onConfirm={() => void remove(removing.id)} onCancel={() => setRemoving(null)} />}
      {wrong && <ConfirmDialog title={t("bills.remove_ask", { name: wrong.name })} confirmLabel={t("bills.remove")} onConfirm={() => void markWrong(wrong)} onCancel={() => setWrong(null)} />}
    </section>
  );
}
