/**
 * Decision: which recurring bill or subscription costs more than it did, so the household cancels it or puts it out to tender.
 *
 * The one list of Laskut: each bill, subscription, contract and saving that still runs, and the bills typed in. The last charge
 * with a chip when its price changed (core's `priceChange`) and the next day. A bill the calendar's block was tapped for scrolls
 * into view. A bill that did not come says so. A row opens to its history and its one action: the mark that ends a subscription with its
 * undo, or the removal of a bill typed in or one that was never a bill. What has ended waits in a folded group. The charges and
 * days are the series' own (`/api/recurring`).
 */
import { useEffect, useState } from "react";
import { api } from "../../api.ts";
import { answerMoney, date, percent, seriesName } from "../../format.ts";
import { t } from "../../text.ts";
import type { Recurring as Series, Scope } from "../../types.ts";
import { ConfirmDialog } from "../ConfirmDialog.tsx";
import { DeltaChip, MarkCell } from "../table/Cells.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { Notice } from "../ui/Notice.tsx";
import type { Calendar } from "./calendar-rows.ts";
import { type Item, wrongBillSubject } from "./items.ts";
import { type MarkControls, RecurringDrill } from "./RecurringDrill.tsx";
import "../../styles/bills-recurring.css";

const ENDED_GROUP = "ended";

export function RecurringList({
  items,
  calendar,
  focus,
  today,
  controls,
  scope,
  onRemoved,
}: {
  items: readonly Item[];
  calendar: Calendar;
  /** The series of the calendar block that was tapped last: its row is scrolled to. */
  focus: { key: string; n: number } | null;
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
  useEffect(() => {
    if (!focus) return;
    const button = [...document.querySelectorAll<HTMLElement>("#laskut-taulukko [data-drill]")].find((b) => b.dataset.drill === focus.key);
    button?.closest("tr")?.scrollIntoView?.({ block: "center" });
  }, [focus]);
  if (items.length === 0) return null;

  // the payment of a saved loan is the loan's, which Varat ja velat keeps: no bill to take off the list
  const loanSeries = new Set(calendar.months.flatMap((m) => m.rows.filter((r) => r.kind === "loan" || r.loanSeries === true).flatMap((r) => (r.seriesId ? [r.seriesId] : []))));
  const listed = items.flatMap((i) => (i.series ? [i.series.id] : []));
  const nameOf = (i: Item) => (i.series ? (seriesName(i.series.id, i.series.typicalAmountCents, listed) ?? i.name) : i.name);
  const live = items.filter((i) => !i.ended);
  const ended = items.filter((i) => i.ended);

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
          {r.missed && <span className="rec-chip rec-chip-rise">{t("bills.status_missed")}</span>}
          {!r.ended && r.series?.payWay === "hand" && <span className="rec-chip">{t("bills.chip_hand")}</span>}
        </MarkCell>
      ),
    },
    {
      key: "last",
      label: t("bills.last"),
      kind: "money",
      main: true,
      cell: (r) => {
        const s = r.series;
        // a bill typed in has no series yet: its own amount is the figure
        if (!s) return answerMoney(r.cents);
        // core's last price move of the series, as a share (no sum of money is made here), told with the price it moved from; a move
        // that the last charge is not the result of (a later charge at another sum) says nothing of the figure shown
        const change = s.priceChange && s.priceChange.fromCents > 0 && s.priceChange.toCents === Math.abs(s.lastAmountCents) ? s.priceChange : null;
        const move = change ? change.toCents / change.fromCents - 1 : 0;
        return (
          <span className="rec-last">
            {answerMoney(s.lastAmountCents)}
            {move !== 0 && <DeltaChip delta={move} text={`${move > 0 ? "+" : ""}${percent(move)}`} meaning="spend" />}
            {move !== 0 && <span className="muted small">{t("bills.price_was", { sum: answerMoney(change!.fromCents) })}</span>}
          </span>
        );
      },
      csv: (r) => (r.series ? r.series.lastAmountCents : r.cents) / 100,
    },
    {
      key: "next",
      label: t("bills.next"),
      kind: "date",
      cell: (r) => (r.ended && r.series ? `${t("bills.contract.ended")} ${date(r.series.lastDate, today)}` : r.next ? (r.next < today ? t("bills.late", { date: date(r.next, today) }) : r.next === today ? t("bills.today") : date(r.next, today)) : "–"),
      phone: "hide",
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
    <section className="span-12 rec-card" id="laskut-taulukko" aria-labelledby="recurring-h">
      <h2 id="recurring-h" className="list-title">{t("bills.title")}</h2>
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
      {calendar.subscriptionsMonthlyCents > 0 && <p className="muted small bill-subscriptions">{t("bills.subscriptions_total", { month: answerMoney(calendar.subscriptionsMonthlyCents), year: answerMoney(calendar.subscriptionsYearCents) })}</p>}
      {removing && <ConfirmDialog title={t("bills.remove_ask", { name: removing.name })} confirmLabel={t("bills.remove")} onConfirm={() => void remove(removing.id)} onCancel={() => setRemoving(null)} />}
      {wrong && <ConfirmDialog title={t("bills.remove_ask", { name: wrong.name })} confirmLabel={t("bills.remove")} onConfirm={() => void markWrong(wrong)} onCancel={() => setWrong(null)} />}
    </section>
  );
}
