// Decision: is the buffer growing and the debt shrinking
import { dayNumber, fromDayNumber, type LoansReport } from "@banking/core";
import { useRef } from "react";
import { useAddLoan } from "../../../components/loans/AddLoan.tsx";
import { BalanceLine } from "../../../charts/forms/BalanceLine.tsx";
import { QuestionChart, ReportPanel } from "../../../charts/forms/parts.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { FigureRow } from "../holdings/FigureRow.tsx";
import { Holdings } from "../holdings/Holdings.tsx";
import { Button } from "../../../components/ui/Button.tsx";
import { navigate } from "../../../hooks.ts";
import { answerMoney, date, dateRange, money, monthLong, moneyIn, oneDecimal, plural, rowMoney, signedMoney } from "../../../format.ts";
import { KeyValue } from "../../../components/table/KeyValue.tsx";
import { partText } from "../../../part.ts";
import { Tiles, type TileItem } from "../../../components/Tiles.tsx";
import "../../../styles/statement.css";
import { BALANCES_ID } from "./ids.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { listsLoans } from "./Loans.tsx";
import { lackingDebts, netLabelOf, showsHead } from "../../../components/net-label.ts";
import { figureName, rich, t, tn } from "../../../text.ts";

/**
 * The page's answer in one row, each figure the one of `holdings` under the name its group has below: what the accounts
 * hold, what is owed and what is left of the first after the second. While a debt lacks its amount the total is told
 * unknown with the count of the missing balances in its name and no known part (a part of a total is no total), and the
 * net is told unknown too, muted, with the count; the ask above the tiles (DebtFree) is the link to where the amounts are added.
 */
export function BalancesTiles({ ctx }: SectionProps) {
  const h = ctx.data.balances.holdings;
  if (!showsHead(ctx.data.balances)) return null;
  const lacking = lackingDebts(h);
  const owes = h.debtCents !== null && h.debtCents > 0;
  const netLabel = netLabelOf(h);
  // the accounts whose figure is the viewer's part by who paid: the fact is told here, not under each account
  const traced = h.accounts.flatMap((a) => (ctx.meta.accounts.find((m) => m.id === a.id)?.traced ? [a] : []));
  // the buffer as the balances report serves it; a buffer that is below zero is no length of time and is not told here
  const buffer = ctx.data.balances.bufferMonths !== null && ctx.data.balances.bufferMonths >= 0 ? ctx.data.balances.bufferMonths : null;
  const items: TileItem[] = [
    {
      label: t("holdings.accounts_total"),
      figure: answerMoney(h.accountsCents!),
      ...(traced.length > 0 || buffer !== null
        ? {
            panel: {
              label: t("holdings.accounts_total"),
              content: (
                <dl className="st-rows">
                  {traced.map((a) => (
                    <FigureRow key={a.id} label={a.name}>
                      {partText(a.part, "account", true)}
                    </FigureRow>
                  ))}
                  {buffer !== null && <FigureRow label={t("rpt.sec_buffer")}>{t("holdings.buffer_months", { months: oneDecimal(buffer) })}</FigureRow>}
                </dl>
              ),
            },
          }
        : {}),
    },
    // the savings accounts' own figure, when other accounts make the total more than it
    ...(h.typeCents.savings !== null && h.accounts.some((a) => a.type !== "savings") ? [{ label: t("holdings.savings_total"), figure: answerMoney(h.typeCents.savings) }] : []),
    // the total of debts is told only when every balance is known; while some are missing the known sum is a part under the unknown total, and the link to the missing amounts is the ask under the tiles
    ...(owes && lacking === 0 ? [{ label: t("holdings.debts_total"), figure: answerMoney(h.debtCents!) }] : []),
    // an unknown total is said, so the row never looks debt-free
    ...(lacking > 0 || h.debtCents === null
      ? [{ label: lacking > 0 ? tn(lacking, "holdings.debts_lacking_one", "holdings.debts_lacking_many") : t("holdings.debts_total"), figure: t("bills.after_unknown") }]
      : []),
    ...(lacking > 0
      ? [
          {
            label: figureName("netWorth"),
            figure: t("bills.after_unknown"),
            unknown: true as const,
            note: tn(lacking, "holdings.balances_missing_one", "holdings.balances_missing_many"),
          },
        ]
      : []),
    ...(owes && lacking === 0 && h.netCents !== null && netLabel
      ? [
          {
            label: netLabel,
            figure: answerMoney(h.netCents),
            panel: {
              label: netLabel,
              // to the cent, so the rows meet the net figure they make up
              content: (
                <KeyValue
                  items={[
                    [t("holdings.accounts_total"), rowMoney(h.accountsCents!)],
                    [t("holdings.debts_total"), rowMoney(-h.debtCents!)],
                    [netLabel, rowMoney(h.netCents), "total"],
                  ]}
                />
              ),
            },
          },
        ]
      : []),
  ];
  return <Tiles items={items} />;
}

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
  const peak = r.peak && now !== null && r.peak.cents !== now ? rich("rpt.bal_peak", { date: date(r.peak.day), peak: money(r.peak.cents, false) }) : null;
  const lowest = r.lowest && rich("rpt.bal_lowest", { date: date(r.lowest.day), amount: money(r.lowest.cents, false) });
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
          <QuestionChart
            id="saldot-kaavio"
            question={t("rpt.bal_q_trend")}
            answer={
              (moved || ctx.spanned || peak || lowest) && (
                <>
                  {ctx.spanned && `${dateRange(ctx.range.from, ctx.range.to, ctx.meta.today)} `}
                  {moved && (
                    <>
                      <span className={`strip-delta ${moved.cents > 0 ? "good" : "bad"}`}>{signedMoney(moved.cents)}</span>
                      {/* a span names its first day already */}
                      {!ctx.spanned && ` ${t("rpt.bal_since", { date: date(moved.from) })}`}
                    </>
                  )}
                  {ctx.spanned && (
                    <>
                      {" "}
                      <Button variant="link" onClick={leaveSpan}>
                        {t("rpt.bl_span_back")}
                      </Button>
                    </>
                  )}
                  {peak && <> {peak}</>}
                  {lowest && <> {lowest}</>}
                </>
              )
            }
            table={tableView}
          >
            <BalanceLine r={r} onSpan={pickSpan} onRelease={leaveSpan} taken={ctx.spanned} />
          </QuestionChart>
          {netChart && (
            <QuestionChart id="saldot-netto" question={t("rpt.nw_q")} answer={t("rpt.nw_from", { date: date(fromDayNumber(dayNumber(r.netWorth.from) + netFirst)) })} table={netTable}>
              <BalanceLine r={{ ...r, daily: r.netWorth, lowest: null }} names={{ aria: t("rpt.nw_aria"), readout: t("rpt.nw_readout"), row: figureName("netWorth") }} />
            </QuestionChart>
          )}
          {/* the page is named Varat ja velat and its net figure is the row above the page; Lainat (shown with a saved or an unsaved loan) lists the loans */}
          <Holdings holdings={r.holdings} meta={ctx.meta} title={null} net={false} loansListed={listsLoans(ctx.data.loans)} />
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
