// Decision: is the buffer growing and the debt shrinking
import { dayNumber, fromDayNumber, type LoansReport } from "@banking/core";
import { useRef } from "react";
import { useAddLoan } from "../../../components/loans/AddLoan.tsx";
import { BalanceLine } from "../../../charts/forms/BalanceLine.tsx";
import { QuestionChart, ReportPanel } from "../../../charts/forms/parts.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { FigureRow } from "../holdings/FigureRow.tsx";
import { Button } from "../../../components/ui/Button.tsx";
import { navigate } from "../../../hooks.ts";
import { date, dateRange, money, monthLong, moneyIn, plural, signedMoney } from "../../../format.ts";
import "../../../styles/statement.css";
import { BALANCES_ID } from "./ids.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { lackingDebts } from "../../../components/net-label.ts";
import { figureName, t } from "../../../text.ts";
import { ChartQuestion } from "../../../components/table/ChartTable.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";

/** The credits the household answered "Maksettu pois" for, each with the day of its last payment (the server's list, latest first): ended, no debt, and not gone from the page. */
export function EndedCredits({ ended }: { ended: LoansReport["ended"] }) {
  if (ended.length === 0) return null;
  return (
    <section>
      <h3 className="st-cap">{t("rpt.ln_ended")}</h3>
      <dl className="st-rows balance-rows">
        {ended.map((e) => (
          <FigureRow key={e.key} label={e.payee}>
            {t("rpt.ln_ended_row", { date: date(e.lastDate) })}
          </FigureRow>
        ))}
      </dl>
    </section>
  );
}

function Balances({ ctx }: SectionProps) {
  const r = ctx.data.balances;
  // the loans are added here, also by a viewer with no account, whose panel has nothing else
  const adding = useAddLoan(ctx.meta, ctx.sayLoan);
  // the address the chart's own pick set: leaving the span goes back one step only from there, else to the twelve months
  const pickedHash = useRef<string | null>(null);
  const pickSpan = (from: string, to: string) => {
    if (from >= to) return;
    navigate("balances", { from, to });
    pickedHash.current = window.location.hash;
  };
  const leaveSpan = () => {
    if (window.location.hash === pickedHash.current) window.history.back();
    else navigate("balances");
  };
  const last = r.months.length - 1;
  // the month in progress has no end yet: its point is the balance of today
  const lastIsToday = last >= 0 && r.months[last] === ctx.running;
  // how far the line of the chart moved over its range, said under its heading; a move under a euro is no move
  const moved = r.change !== null && Math.abs(r.change.cents) >= 100 ? r.change : null;
  // the highest day of the chart's line beside the balance it ends on, told only while the two differ, and its lowest day
  const now = lastIsToday ? (r.daily.cents.at(-1) ?? null) : null;
  const peak = r.peak && now !== null && r.peak.cents !== now ? r.peak : null;
  const lowest = r.lowest;
  const monthRows = r.months.map((_, i) => i);
  const tableColumns: Column<number>[] = [
    {
      key: "month",
      label: t("rpt.month"),
      kind: "text",
      rowHead: true,
      cell: (i) => (i === last && lastIsToday ? t("rpt.sm_running", { month: monthLong(r.months[i]!) }) : monthLong(r.months[i]!)),
    },
    {
      key: "total",
      label: t("rpt.bal_total_est"),
      kind: "money",
      main: true,
      cell: (i) => (r.total[i] === null ? "–" : money(r.total[i]!, false)),
    },
    {
      key: "change",
      label: t("rpt.bal_month_change"),
      kind: "money",
      cell: (i) => (r.monthChange[i] === null || r.monthChange[i] === undefined ? "–" : signedMoney(r.monthChange[i]!)),
    },
  ];
  // the net line is told with the net figure: no debt, or a debt with no balance, has none
  const netDays = r.netWorth.cents.filter((v) => v !== null).length;
  const netFirst = r.netWorth.cents.findIndex((v) => v !== null);
  const netChart = r.holdings.debtCents !== null && r.holdings.debtCents > 0 && lackingDebts(r.holdings) === 0 && netDays >= 2;
  const netTable = (
    <Table
      caption={t("rpt.nw_by_month")}
      rows={monthRows}
      rowKey={(i) => r.months[i]!}
      search={false}
      columns={[
        { key: "month", label: t("rpt.month"), kind: "text", rowHead: true, cell: (i) => monthLong(r.months[i]!) },
        { key: "net", label: figureName("netWorth"), kind: "money", main: true, cell: (i) => (r.accountsLessDebt[i] === null ? "–" : money(r.accountsLessDebt[i]!, false)) },
      ]}
    />
  );
  const tableView = (
    <Table caption={t("rpt.bal_by_month")} rows={monthRows} rowKey={(i) => r.months[i]!} search={false} columns={tableColumns} />
  );
  return (
    <ReportPanel
      id={section.id}
      title={section.title}
      actions={adding.opener}
    >
      {ctx.loanSaid && (
        <p className="loan-said" role="status">
          {ctx.loanSaid}
        </p>
      )}
      {adding.form}
      {/* a viewer with no account has nothing more here */}
      {r.accounts.length > 0 && (
        <>
          <figure className="qc" aria-label={t("rpt.bal_q_trend")}>
            {(moved || ctx.spanned || peak || lowest) && (
              <div className="bal-trend-facts">
                {/* a span names its first and last day; else the change is since the first day of the chart */}
                {moved && (
                  <div>
                    <p className="kicker">{ctx.spanned ? dateRange(ctx.range.from, ctx.range.to, ctx.meta.today) : t("rpt.bal_since", { date: date(moved.from) })}</p>
                    <span className={`strip-delta ${moved.cents > 0 ? "good" : "bad"}`}>{signedMoney(moved.cents)}</span>
                  </div>
                )}
                {peak && (
                  <div>
                    <p className="kicker">{t("rpt.bal_peak", { date: date(peak.day) })}</p>
                    <strong>{money(peak.cents, false)}</strong>
                  </div>
                )}
                {lowest && (
                  <div>
                    <p className="kicker">{t("rpt.bal_lowest", { date: date(lowest.day) })}</p>
                    <strong>{money(lowest.cents, false)}</strong>
                  </div>
                )}
                {ctx.spanned && (
                  <Button variant="link" onClick={leaveSpan}>
                    {t("rpt.bl_span_back")}
                  </Button>
                )}
              </div>
            )}
            <ChartWithTable
              chart={<BalanceLine r={r} onSpan={pickSpan} onRelease={leaveSpan} taken={ctx.spanned} />}
              table={<ChartQuestion.Provider value={t("rpt.bal_q_trend")}>{tableView}</ChartQuestion.Provider>}
            />
          </figure>
          {netChart && (
            <QuestionChart id="saldot-netto" question={t("rpt.nw_q")} answer={t("rpt.nw_from", { date: date(fromDayNumber(dayNumber(r.netWorth.from) + netFirst)) })} table={netTable}>
              <BalanceLine r={{ ...r, daily: r.netWorth, lowest: null }} names={{ aria: t("rpt.nw_aria"), readout: t("rpt.nw_readout"), row: figureName("netWorth") }} />
            </QuestionChart>
          )}
          {ctx.data.loans.ended.length > 0 && <hr className="qc-rule" />}
          <EndedCredits ended={ctx.data.loans.ended} />
          {r.missing.length > 0 && (
            <>
              <hr className="qc-rule" />
              <QuestionChart id="saldot-puuttuvat" question={t("rpt.bal_q_missing")} answer={<span className="strip-delta bad">{t("rpt.bal_missing", { count: plural(r.missing.length, t("rpt.u_account"), t("rpt.u_accounts")) })}</span>}>
                <dl className="st-rows balance-rows">
                  {r.missing.map((m) => (
                    <FigureRow key={m.accountId} label={m.name}>
                      {m.foreign ? moneyIn(m.foreign.cents, m.foreign.currency) : t("rpt.bal_unknown")}
                    </FigureRow>
                  ))}
                </dl>
              </QuestionChart>
            </>
          )}
        </>
      )}
    </ReportPanel>
  );
}

export const section: ReportSection = {
  id: BALANCES_ID,
  get title() {
    return t("rpt.sec_balances");
  },
  order: 110,
  page: "balances",
  reports: ["balances", "loans"],
  Component: Balances,
};
