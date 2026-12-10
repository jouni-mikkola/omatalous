// Decision: is the household spending more than it earns, month after month, and what did a month's money go to
import { getCategory, groupLabel, monthEnd } from "@banking/core";
import { useState } from "react";
import { MonthStack, type StackMonth, type StackPart } from "../../../charts/forms/MonthStack.tsx";
import { LiveReadout } from "../../../charts/kit/Readout.tsx";
import { type Month, monthColumns } from "../../../components/table/month-columns.ts";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { css } from "../../../css.ts";
import { Table } from "../../../components/table/Table.tsx";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { Segmented } from "../../../components/ui/Segmented.tsx";
import { answerMoney, language, monthLabel, monthLong, monthTitle, percent, signedMoney } from "../../../format.ts";
import { monthName } from "../../../month-name.ts";
import { t } from "../../../text.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-months.css";

type Mode = "all" | "regular";
type Spending = NonNullable<ReportsData["spendingMonths"]>;

/** Tapahtumat's list of one category in one month. */
const categoryHref = (category: string, month: string): string => `#/transactions?category=${category}&from=${month}-01&to=${monthEnd(month)}`;

/** The hundred or so ticks of a long period would run into each other: from 14 months on, every other one is named. */
const tickOf = (month: string, i: number, n: number): string => (n > 13 && (n - 1 - i) % 2 === 1 ? "" : monthLabel(month));

/**
 * Tulot ja menot: the months of the period as columns of spending stacked by group, the income as a line over them. One month is
 * lit; the readout above the chart names its spending, income and difference, and the list under it divides the month by group
 * and, opened, by category. A click on a column picks the month, a click on a part or a row of the list picks the group, and the switch
 * leaves the large purchases (a car, a sofa) out of the columns. Every figure is the answer's: the switch and the difference
 * subtract whole cents of it.
 */
function Months({ ctx }: SectionProps) {
  const spending = ctx.data.spendingMonths;
  const cashflow = ctx.data.cashflowMonths;
  const [mode, setMode] = useState<Mode>("all");
  const [month, setMonth] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [part, setPart] = useState<string | null>(null);
  // a group of the grey part that the list names in the picked month: it opens without lighting a part of the chart
  const [opened, setOpened] = useState<string | null>(null);
  if (!spending || !cashflow || spending.months.length === 0) return null;
  const sm: Spending = spending;
  const n = sm.months.length;
  const incomeOf = new Map(cashflow.months.map((m) => [m.month, m.incomeCents]));
  const creditOf = new Map(cashflow.months.map((m) => [m.month, m]));
  const lastWhole = sm.complete.lastIndexOf(true);
  const picked = Math.max(0, month !== null && sm.months.includes(month) ? sm.months.indexOf(month) : lastWhole >= 0 ? lastWhole : n - 1);
  const cut = (i: number, k: number) => (sm.groups[k]!.values[i] ?? 0) - (mode === "regular" ? (sm.groups[k]!.large[i] ?? 0) : 0);
  const parts: StackPart[] = sm.groups.map((g) => ({ key: g.group, tint: g.tint, label: g.label }));
  const months: StackMonth[] = sm.months.map((m, i) => ({
    month: m,
    tick: tickOf(m, i, n),
    name: `${monthName({ month: m, complete: sm.complete[i]!, unknown: sm.totals[i] === null }, ctx.running)}, ${answerMoney(sm.groups.reduce((s, _, k) => s + cut(i, k), 0))}`,
    partial: !sm.complete[i],
    cents: sm.groups.map((_, k) => cut(i, k)),
    income: incomeOf.get(m) ?? null,
  }));
  const shown = hovered ?? picked;
  const lit = months[shown]!;
  const total = lit.cents.reduce((s, v) => s + v, 0);
  const groupRow = part === null ? undefined : { label: parts.find((p) => p.key === part)!.label, cents: lit.cents[parts.findIndex((p) => p.key === part)]! };
  // the table of months follows the switch: a month without its large purchases reads as the columns do
  const tableMonths = mode === "regular" ? cashflow.months.map((m) => ({ ...m, grossSpendCents: m.regularSpendCents })) : cashflow.months;
  // the difference of the printed figures, so the three read as a sum
  const wholeEuros = (cents: number): number => Math.round(cents / 100) * 100;
  const kicker = t("rpt.ms_spend", { month: monthLong(lit.month) });
  // what a loan paid of the month: named beside Erotus, which the income did not have to cover alone
  const credit = creditOf.get(lit.month);
  // the money in that is no pay: from persons, refunds
  const otherIncome = credit?.otherIncomeCents ?? 0;

  // the list under the chart is the picked month's, not the previewed one
  const own = months[picked]!;
  const ownTotal = own.cents.reduce((s, v) => s + v, 0);
  const categoryCents = (c: Spending["categories"][number]): number => (c.values[picked] ?? 0) - (mode === "regular" ? (c.large[picked] ?? 0) : 0);
  const partRows = parts.map((p, k) => ({ ...p, cents: own.cents[k]!, chart: true })).filter((r) => r.cents > 0);
  // the grey part holds the groups that were small over the whole period; a group that is no smaller in the picked month than a row the list names stands on its own
  const floor = Math.min(...partRows.filter((r) => r.tint !== null).map((r) => r.cents));
  const restGroups = new Map<string, number>();
  for (const c of sm.categories.filter((x) => x.group === "Muut")) restGroups.set(getCategory(c.category).group, (restGroups.get(getCategory(c.category).group) ?? 0) + categoryCents(c));
  const named = [...restGroups].filter(([group, cents]) => group !== "Muut" && cents >= floor && cents > 0);
  const rows = [
    ...partRows.map((r) => (r.key === "Muut" ? { ...r, cents: r.cents - named.reduce((s, [, cents]) => s + cents, 0) } : r)).filter((r) => r.cents > 0),
    ...named.map(([group, cents]) => ({ key: group, tint: null, label: groupLabel(group, language()), cents, chart: false })),
  ].sort((a, b) => Number(a.tint === null && a.key === "Muut") - Number(b.tint === null && b.key === "Muut") || Number(a.tint === null) - Number(b.tint === null) || b.cents - a.cents);
  const categories = (key: string) =>
    sm.categories
      .filter((c) => (named.some(([g]) => g === key) ? c.group === "Muut" && getCategory(c.category).group === key : c.group === key && !(key === "Muut" && named.some(([g]) => g === getCategory(c.category).group))))
      .map((c) => ({ id: c.category, label: c.label, cents: (c.values[picked] ?? 0) - (mode === "regular" ? (c.large[picked] ?? 0) : 0) }))
      .filter((c) => c.cents > 0)
      .sort((a, b) => b.cents - a.cents);

  return (
    <div className="ms" id={section.id}>
      <section className="panel panel-lime ms-panel" aria-label={section.title}>
        <header className="ms-head">
          <h2 className="finding">{t("rpt.page_income")}</h2>
          <Segmented
            label={t("rpt.ms_mode")}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setHovered(null);
            }}
            options={[
              { value: "all", label: t("rpt.ms_all") },
              { value: "regular", label: t("rpt.ms_regular") },
            ]}
          />
        </header>
        <div className="ms-readout">
          <div>
            <p className="kicker ms-label">{kicker}</p>
            <HeroFigure text={answerMoney(total)} />
          </div>
          <ul className="ms-rows">
            <li>
              <span>{t("rpt.strip_income")}</span>
              <b className="num">{lit.income === null ? "–" : answerMoney(lit.income)}</b>
            </li>
            {otherIncome > 0 && (
              <li>
                <span>{t("rpt.ms_other_in")}</span>
                <b className="num">{answerMoney(otherIncome)}</b>
              </li>
            )}
            <li>
              <span>{t("rpt.strip_net")}</span>
              <b className="num">{lit.income === null ? "–" : signedMoney(wholeEuros(lit.income) - wholeEuros(total))}</b>
            </li>
            {credit && credit.borrowedCents > 0 && (
              <li>
                <span>{t("rpt.ms_borrowed")}</span>
                <b className="num">{answerMoney(credit.borrowedCents)}</b>
              </li>
            )}
            {credit && credit.financedCents > 0 && mode === "all" && (
              <li>
                <span>{t("rpt.ms_financed")}</span>
                <b className="num">{answerMoney(credit.financedCents)}</b>
              </li>
            )}
            {groupRow && (
              <li className="is-group">
                <span>{groupRow.label}</span>
                <b className="num">{answerMoney(groupRow.cents)}</b>
              </li>
            )}
          </ul>
        </div>
        <MonthStack
          months={months}
          parts={parts}
          picked={picked}
          hovered={hovered}
          part={part}
          onHover={setHovered}
          onPick={(i) => setMonth(sm.months[i]!)}
          onPart={(key) => setPart((was) => (was === key ? null : key))}
          label={t("rpt.ms_chart")}
        />
        <LiveReadout text={`${kicker} ${answerMoney(total)}`} />
      </section>
      <section className="ms-list" aria-label={monthLong(own.month)}>
        <h3 className="list-title">{monthTitle(own.month)}</h3>
        <ul className="ms-groups">
          {rows.map((r) => {
            // the bar is the row's share of the largest row, so the largest fills its track
            const largest = Math.max(1, ...rows.map((x) => x.cents));
            const open = r.chart ? part === r.key : opened === r.key;
            return (
              <li key={r.key}>
                <button type="button" className="ms-group" aria-expanded={open} onClick={() => (r.chart ? setPart(open ? null : r.key) : setOpened(open ? null : r.key))}>
                  <span className="ms-name">
                    <i className="ms-dot" data-tint={r.tint ?? undefined} aria-hidden="true" />
                    {r.label}
                  </span>
                  <span className="ms-bar" data-tint={r.tint ?? undefined} aria-hidden="true">
                    <i ref={css({ "inline-size": `${Math.max(1, Math.round((r.cents / largest) * 100))}%` })} />
                  </span>
                  <span className="ms-share">{percent(r.cents / ownTotal)}</span>
                  <b className="num">{answerMoney(r.cents)}</b>
                </button>
                {open && (
                  <ul className="ms-cats">
                    {categories(r.key).map((c) => (
                      <li key={c.id}>
                        <a href={categoryHref(c.id, own.month)}>{c.label}</a>
                        <b className="num">{answerMoney(c.cents)}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <ChartWithTable
        chart={null}
        title={t("table.folded_months")}
        rows={cashflow.months.length}
        table={<Table<Month> caption={t("rpt.sec_cashflow")} rows={tableMonths} rowKey={(m) => m.month} columns={monthColumns(cashflow.months, ctx.running, true)} search={false} />}
      />
    </div>
  );
}

export const section: ReportSection = {
  id: "tulot-ja-menot",
  get title() {
    return t("rpt.sec_cashflow");
  },
  order: 10,
  page: "reports",
  // the income report is read for the months it counts incomplete, which the line leaves without a point
  reports: ["income", "cashflowMonths", "spendingMonths"],
  visible: (ctx) => ctx.meta.accounts.length > 0,
  open: true,
  Component: Months,
};
