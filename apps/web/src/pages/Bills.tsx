/**
 * Decision: what is coming in the next twelve months, and which bill, contract or subscription to drop.
 *
 * Laskut starts with the bills before payday against the money on the accounts (BillsBar, core's `billsBeforePayday`),
 * then the twelve months in one low picture (MonthColumns: the bills that come every month and the rest, the months to come
 * marked as estimates), and under it one table for the month picked on the picture (the
 * running month, or the next, until one is picked): the bills, the pays and the regular saving of the month
 * and what is left after the bills (BillsTable), and under that each contract with its cost a month and a year (ContractsYear,
 * the `fixedCosts` report). A bill the history cannot
 * know yet is added by hand behind "Lisää lasku", a secondary action of the bar's card, and is a row of the table. Every figure
 * comes from core's bill calendar and `upcoming` report (`billCalendar`, `isSubscription`, `isContract`, `isSavingsPlan`);
 * the page adds up nothing. A subscription marked as cancelled is out of every total. A mark is on one series
 * (`seriesMarkSubject`); an old one on a merchant still covers every series of it. Instalment plans and loans are asked
 * in Tarkistettavat, never here.
 *
 * Under the bar a sentence says what the next month and the dearest one cost, and three figures give the year's bills, what
 * the next month leaves after them and what to set aside a month for the bills that come less often (all of `billCalendar`).
 * Under the picture the picked month is drawn by day (BillDays), the days of a pay marked.
 */
import { type BillsBeforePayday, cancelledSubjects, countingMark, type MarkKind, marksBySubject, NO_INPUTS, seriesMarkSubject, type UserMark } from "@banking/core";
import { useState } from "react";
import { api, query } from "../api.ts";
import { MonthColumns } from "../charts/forms/MonthColumns.tsx";
import { BillDays } from "../components/bills/BillDays.tsx";
import { BillForm } from "../components/bills/BillForm.tsx";
import { BillsBar } from "../components/bills/BillsBar.tsx";
import { BillsTable, type MarkControls } from "../components/bills/BillsTable.tsx";
import { monthsWithBills, nothingToCome, startOpenMonth } from "../components/bills/calendar-rows.ts";
import { ContractsYear } from "../components/bills/ContractsYear.tsx";
import { billItems } from "../components/bills/items.ts";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Figure } from "../components/Figure.tsx";
import { ChartWithTable } from "../components/table/selection.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { answerMoney, monthLong, monthOnto, monthStarting } from "../format.ts";
import { useApi } from "../hooks.ts";
import { t, tn } from "../text.ts";
import type { Meta, Recurring as Series, ReportsData, Scope } from "../types.ts";
import "../styles/table.css";
import "../styles/bills.css";
import "../styles/statement.css";

export function Bills({ meta, scope }: { meta: Meta; scope: Scope }) {
  const recurring = useApi<{ series: Series[]; marks: UserMark[] }>(`/api/recurring${query({ scope })}`);
  // the calendar of the twelve months, and the bills typed in, which are the `upcoming` report's list
  const reports = useApi<ReportsData>(`/api/reports${query({ scope, reports: "billCalendar,upcoming,fixedCosts" })}`);
  // the bills before payday laid against the money; the page stands without it while it is on the way
  const ahead = useApi<{ ahead: { beforePayday: BillsBeforePayday } }>(`/api/ahead${query({ scope })}`);
  // what the last save answered: fresher than the list the page was loaded with
  const [saved, setSaved] = useState<UserMark[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const failed = [recurring, reports].find((r) => r.error && !r.data);
  if (failed) {
    return (
      <ErrorCard
        message={failed.error ?? ""}
        onRetry={() => {
          recurring.reload();
          reports.reload();
        }}
      />
    );
  }
  if (!recurring.data || !reports.data) return <BillsLoading />;

  const { series } = recurring.data;
  const { billCalendar: calendar, upcoming, fixedCosts } = reports.data;
  const label = (id: string) => meta.categories.find((c) => c.id === id)?.label ?? id;
  const markList = saved ?? recurring.data.marks;
  const marks = marksBySubject(markList);
  const cancelled = cancelledSubjects({ ...NO_INPUTS, marks: markList });
  // a typed-in bill or a mark changes what the calendar holds
  const refresh = () => {
    reports.reload();
    ahead.reload();
  };
  // the line that says a bill was added goes with the bill
  const removed = () => {
    setAdded(null);
    refresh();
  };
  const save = (subject: string, mark: MarkKind | null) => {
    setBusy(true);
    setMarkError(null);
    api<{ marks: UserMark[] }>("/api/marks", { method: "PUT", body: { subject, mark } })
      .then((res) => {
        setSaved(res.marks);
        refresh();
      })
      .catch((e: Error) => setMarkError(e.message))
      .finally(() => setBusy(false));
  };
  // a new mark is on the one series; a mark is taken away under its own subject, which for an old one is the merchant
  const controls: MarkControls = {
    markOf: (s) => countingMark(marks, s, meta.today),
    busy,
    set: (s, mark) => save(seriesMarkSubject(s), mark),
    clear: (mark) => save(mark.subject, null),
  };
  const items = billItems({ series, typed: upcoming.manual, cancelled, marks, today: meta.today });
  const listed = items.length > 0 || calendar.months.some((m) => m.rows.length > 0);
  const { drawn, empty } = monthsWithBills(calendar);
  // the month the sentence already named says its sum once
  const dearest = calendar.dearest && calendar.dearest.month !== calendar.next?.month ? calendar.dearest : null;
  // what the month after today's leaves, told while it is known and something is still to come
  const following = calendar.months[1];
  const afterKnown = following !== undefined && !nothingToCome(following) && following.afterCents !== null;
  const barShown = (ahead.data?.ahead.beforePayday.bills.length ?? 0) > 0;
  // "Lisää lasku" is in the card of the bills before payday; with no such card it is in the head of the card under it
  const add = (
    <div className="bills-add">
      <Button
        onClick={() => {
          setAdding(true);
          setAdded(null);
        }}
      >
        {t("bills.form.add")}
      </Button>
      {/* the dialog opens over the card, so the page stays where it was */}
      {adding && (
        <BillForm
          today={meta.today}
          onCancel={() => setAdding(false)}
          onAdded={(name) => {
            setAdding(false);
            setAdded(name);
            refresh();
          }}
        />
      )}
    </div>
  );
  return (
    <div className={`page-grid ${recurring.loading || reports.loading ? "loading" : ""}`}>
      {ahead.data && <BillsBar before={ahead.data.ahead.beforePayday} today={meta.today} action={add} />}
      {(added || calendar.unknownCount > 0) && (
        <div className="span-12">
          {added && (
            <p className="small muted" role="status">
              {t("bills.added", { name: added })}
            </p>
          )}
          {calendar.unknownCount > 0 && <p className="bills-lead bills-unknown">{tn(calendar.unknownCount, "bills.unknown_one", "bills.unknown_many")}</p>}
        </div>
      )}
      {listed && (calendar.next || dearest || calendar.billsCents > 0) && (
        <div className="card span-12">
          {(calendar.next || dearest) && (
            <p className="bills-lead">
              {calendar.next &&
                (calendar.next.debtCents > 0
                  ? t("bills.due_debt", { month: monthStarting(calendar.next.month), bills: answerMoney(calendar.next.billsCents), debt: answerMoney(calendar.next.debtCents) })
                  : t("bills.due", { month: monthStarting(calendar.next.month), bills: answerMoney(calendar.next.billsCents) }))}
              {dearest && ` ${t("bills.dearest", { month: monthLong(dearest.month), bills: answerMoney(dearest.billsCents) })}`}
            </p>
          )}
          <div className="key-figures bills-figures">
            <div className="kf">
              <span className="kf-label">{t("bills.fig_year")}</span>
              <Figure text={answerMoney(calendar.billsCents)} size="l" />
              <span className="kf-sub">{t("bills.fig_year_per", { perMonth: answerMoney(calendar.perMonthCents) })}</span>
            </div>
            {following && afterKnown && (
              <div className="kf">
                <span className="kf-label">{t("bills.fig_after", { month: monthOnto(following.month) })}</span>
                <Figure text={answerMoney(following.afterCents!)} size="l" />
                {following.incomeCents > 0 && <span className="kf-sub">{t("bills.sum_income", { sum: answerMoney(following.incomeCents) })}</span>}
              </div>
            )}
            {calendar.yearlyCents > 0 && (
              <div className="kf">
                <span className="kf-label">{t("bills.fig_reserve")}</span>
                <Figure text={answerMoney(calendar.reserveMonthlyCents)} size="l" />
                <span className="kf-sub">{t("bills.fig_reserve_year", { sum: answerMoney(calendar.yearlyCents) })}</span>
              </div>
            )}
          </div>
        </div>
      )}
      {markError && <Notice tone="error">{markError}</Notice>}
      {listed ? (
        <ChartWithTable
          chart={(pick) => {
            // the picked month, else the one the table starts open on
            const shown = calendar.months.find((m) => m.month === (pick.selected ?? startOpenMonth(calendar, items))) ?? calendar.months[0]!;
            return (
              <>
                <section className="card span-12" aria-labelledby="bills-months-h">
                  <div className="bills-head">
                    <h2 id="bills-months-h">{t("bills.months_title")}</h2>
                    {!barShown && add}
                  </div>
                  <MonthColumns
                    months={drawn.map((m) => ({ month: m.month, complete: true, paid: [m.paidRegularCents, m.paidLessOftenCents], parts: [m.regularCents, m.lessOftenCents], totalCents: m.wholeBillsCents }))}
                    series={[
                      { key: "regular", label: t("bills.series_regular") },
                      { key: "rare", label: t("bills.series_rare") },
                    ]}
                    tone="spending"
                    usual={fixedCosts.monthlyCents > 0 ? { cents: fixedCosts.monthlyCents, label: `${t("kind.usual")} ${answerMoney(fixedCosts.monthlyCents)}`, short: `${t("kind.usual")} ${answerMoney(fixedCosts.monthlyCents)}` } : null}
                    today={meta.today}
                    ahead={t("bills.month_estimate")}
                    keepHeight
                    low
                    states={{ paid: t("bills.total_paid"), coming: t("bills.total_coming") }}
                    running={calendar.months[0]!.month}
                    resting={shown.month}
                    // picking the month the table shows keeps it; Escape lets go
                    onSelect={(month) => month !== pick.selected && pick.select(month)}
                    label={t("bills.chart_label")}
                  />
                  {empty.length > 0 && <p className="small muted">{empty.length === 1 ? t("bills.months_empty_one", { month: monthLong(empty[0]!) }) : t("bills.months_empty_many", { from: empty[0]!.slice(0, 4) === empty[empty.length - 1]!.slice(0, 4) ? monthLong(empty[0]!).replace(/\s\d{4}$/, "") : monthLong(empty[0]!), to: monthLong(empty[empty.length - 1]!) })}</p>}
                </section>
                {shown.billsCents > 0 && (
                  <section className="card span-12" aria-labelledby="bills-days-h">
                    <h2 id="bills-days-h">{t("bills.days_label", { month: monthLong(shown.month) })}</h2>
                    <BillDays month={shown} />
                  </section>
                )}
                <div className="span-12">
                  {/* the pick replaces the whole table, so its month is said once, when it changes */}
                  <p className="sr-only" role="status">
                    {t("bills.table_month", { month: monthLong(shown.month) })}
                  </p>
                  <BillsTable calendar={calendar} items={items} controls={controls} label={label} scope={scope} month={shown.month} onRemoved={removed} />
                </div>
              </>
            );
          }}
        />
      ) : (
        <div className="card span-12 bills-first">
          <div className="bills-head">
            <h2>{t("bills.first_title")}</h2>
            {!barShown && add}
          </div>
        </div>
      )}
      <ContractsYear fixed={fixedCosts} />
    </div>
  );
}

/** The page while its answers are on the way: the frame of the two cards at their size. */
function BillsLoading() {
  return (
    <div className="page-grid" role="status" aria-live="polite">
      {["span-12", "span-12"].map((span, k) => (
        <div key={k} className={`card skeleton ${span}`} aria-hidden="true">
          <span className="sk-bar sk-head" />
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="sk-row">
              <span className="sk-bar sk-name" />
              <span className="sk-bar sk-num" />
            </span>
          ))}
        </div>
      ))}
      <span className="sr-only">{t("load.loading")}</span>
    </div>
  );
}
