/**
 * Decision: what is coming in the next twelve months, and which bill, contract or subscription to drop.
 *
 * Laskut starts with the calendar (BillCalendar): one month as a grid of days with each bill a block sized by its sum, the twelve
 * months as bars to pick the month from, and the month's figure above (core's `billCalendar`). A tapped block names its bill in a
 * row under the grid and brings the list to it. Under it the one list of the bills, subscriptions and contracts with their last
 * charge, where a row opens to its history and its mark or removal (RecurringList, the `fixedCosts` report).
 * A bill the history cannot know yet is added by hand behind "Lisää lasku" in the calendar's head, and is a row of the list. Every figure
 * comes from core's bill calendar and `upcoming` report (`billCalendar`, `isSubscription`, `isContract`, `isSavingsPlan`);
 * the page adds up nothing. A subscription marked as cancelled is out of every total. A mark is on one series
 * (`seriesMarkSubject`); an old one on a merchant still covers every series of it. Instalment plans and loans are asked
 * in Tarkistettavat, never here.
 */
import { addMonths, cancelledSubjects, countingMark, type MarkKind, marksBySubject, monthOf, NO_INPUTS, seriesMarkSubject, type UserMark } from "@banking/core";
import { useState } from "react";
import { api, query } from "../api.ts";
import { BillForm } from "../components/bills/BillForm.tsx";
import { BillCalendar } from "../components/bills/BillCalendar.tsx";
import { billItems } from "../components/bills/items.ts";
import type { MarkControls } from "../components/bills/RecurringDrill.tsx";
import { RecurringList } from "../components/bills/RecurringList.tsx";
import { FixedPayments } from "../components/bills/FixedPayments.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Button } from "../components/ui/Button.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { useApi } from "../hooks.ts";
import { t, tn } from "../text.ts";
import type { Meta, Recurring as Series, ReportsData, Scope } from "../types.ts";
import "../styles/table.css";
import "../styles/bills.css";
import "../styles/statement.css";

/** The months the dots of the recurring payments reach back, the running one included. */
const FIXED_MONTHS = 20;

export function Bills({ meta, scope }: { meta: Meta; scope: Scope }) {
  const recurring = useApi<{ series: Series[]; marks: UserMark[] }>(`/api/recurring${query({ scope })}`);
  // the calendar of the twelve months, and the bills typed in, which are the `upcoming` report's list
  const reports = useApi<ReportsData>(`/api/reports${query({ scope, reports: "billCalendar,upcoming,fixedCosts" })}`);
  // the payments that come every month, a dot for each month; the page does not wait for them
  const fixedPayments = useApi<ReportsData>(`/api/reports${query({ scope, reports: "fixedPayments", from: `${addMonths(monthOf(meta.today), 1 - FIXED_MONTHS)}-01`, to: meta.today })}`);
  // what the last save answered: fresher than the list the page was loaded with
  const [saved, setSaved] = useState<UserMark[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  // the bill a block of the calendar was tapped for: the list opens at its row (`n` makes a second tap on the same bill count)
  const [focus, setFocus] = useState<{ key: string; n: number } | null>(null);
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
  const markList = saved ?? recurring.data.marks;
  const marks = marksBySubject(markList);
  const cancelled = cancelledSubjects({ ...NO_INPUTS, marks: markList });
  // a typed-in bill or a mark changes what the calendar holds
  const refresh = () => {
    recurring.reload();
    reports.reload();
    fixedPayments.reload();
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
  const history = new Map(fixedCosts.rows.map((r) => [r.id, r.monthlyPaidCents]));
  const listed = items.length > 0 || calendar.months.some((m) => m.rows.length > 0);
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
      {listed && (
        <div className="span-12">
          <BillCalendar calendar={calendar} history={history} today={meta.today} action={add} onPick={(key) => setFocus((was) => (key ? { key, n: (was?.n ?? 0) + 1 } : null))} />
        </div>
      )}
      {fixedPayments.data && fixedPayments.data.fixedPayments.payees.length > 0 && (
        <div className="span-12">
          <FixedPayments fixed={fixedPayments.data.fixedPayments} today={meta.today} />
        </div>
      )}
      {(added || calendar.unknownCount > 0) && (
        <div className="span-12">
          {added && (
            <p className="small muted" role="status">
              {t("bills.added", { name: added })}
            </p>
          )}
          {calendar.unknownCount > 0 && <p className="bills-unknown">{tn(calendar.unknownCount, "bills.unknown_one", "bills.unknown_many")}</p>}
        </div>
      )}
      {markError && <Notice tone="error">{markError}</Notice>}
      {!listed && (
        <div className="card span-12 bills-first">
          <div className="bills-head">
            <h2>{t("bills.first_title")}</h2>
            {add}
          </div>
        </div>
      )}
      <RecurringList items={items} calendar={calendar} focus={focus} today={meta.today} controls={controls} scope={scope} onRemoved={removed} />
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
