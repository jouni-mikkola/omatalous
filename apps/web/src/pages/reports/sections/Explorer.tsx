// Decision: which category and which payee made a month's spending, and what the same month a year earlier held
import { addMonths, monthEnd } from "@banking/core";
import { useState } from "react";
import { MonthStack, type StackMonth, type StackPart } from "../../../charts/forms/MonthStack.tsx";
import { LiveReadout } from "../../../charts/kit/Readout.tsx";
import { query } from "../../../api.ts";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { css } from "../../../css.ts";
import { answerMoney, monthLabel, monthLong, monthTitle, percent } from "../../../format.ts";
import { monthName } from "../../../month-name.ts";
import { t, tn } from "../../../text.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-months.css";
import "../../../styles/report-explore.css";

type Spending = NonNullable<ReportsData["spendingMonths"]>;

/** The hundred or so ticks of a long period would run into each other: from 14 months on, every other one is named. */
const tickOf = (month: string, i: number, n: number): string => (n > 13 && (n - 1 - i) % 2 === 1 ? "" : monthLabel(month));

/**
 * The page's address with the month (`m`) and the category (`c`) the explorer is at changed; a null leaves the parameter out.
 * Each step is its own entry in the browser's history, so Back climbs one level.
 */
function stepHref(address: URLSearchParams, patch: { m?: string | null; c?: string | null }): string {
  const next = new URLSearchParams(address);
  next.set("q", "erittely");
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) next.delete(key);
    else if (value !== undefined) next.set(key, value);
  }
  return `#/reports?${next.toString()}`;
}

/**
 * Menojen erittely: one lime panel at every level, its content changing as the reader goes down. Level 0 and 1: the months as
 * columns stacked by group with the income as a line, the picked month's groups under it and, opened, its categories. Level 2
 * (`c` in the address): the columns of that one category, and under them its payees of the picked month, each a link to the
 * rows. A hollow outline behind a column is the same month a year earlier, drawn only where the same accounts hold that month.
 * Every figure is the answer's.
 */
function Explorer({ ctx }: SectionProps) {
  const spending = ctx.data.spendingMonths;
  const cashflow = ctx.data.cashflowMonths;
  const [hovered, setHovered] = useState<number | null>(null);
  const [part, setPart] = useState<string | null>(null);
  if (!spending || !cashflow || spending.months.length === 0) return null;
  const sm: Spending = spending;
  const address = ctx.address ?? new URLSearchParams();
  const n = sm.months.length;
  const lastWhole = sm.complete.lastIndexOf(true);
  const asked = address.get("m");
  const picked = Math.max(0, asked !== null && sm.months.includes(asked) ? sm.months.indexOf(asked) : lastWhole >= 0 ? lastWhole : n - 1);
  const category = sm.categories.find((c) => c.category === address.get("c")) ?? null;
  const incomeOf = new Map(cashflow.months.map((m) => [m.month, m.incomeCents]));
  const go = (patch: Parameters<typeof stepHref>[1]) => {
    window.location.hash = stepHref(address, patch);
  };
  const parts: StackPart[] = category ? [{ key: category.category, tint: category.tint, label: category.label }] : sm.groups.map((g) => ({ key: g.group, tint: g.tint, label: g.label }));
  const months: StackMonth[] = sm.months.map((m, i) => {
    const cents = category ? [category.values[i] ?? 0] : sm.groups.map((g) => g.values[i] ?? 0);
    return {
      month: m,
      tick: tickOf(m, i, n),
      name: `${monthName({ month: m, complete: sm.complete[i]!, unknown: sm.totals[i] === null }, ctx.running)}, ${answerMoney(cents.reduce((s, v) => s + v, 0))}`,
      partial: !sm.complete[i],
      cents,
      income: category ? null : (incomeOf.get(m) ?? null),
      previous: category ? category.previous[i] : sm.previousTotals[i],
    };
  });
  const shown = hovered ?? picked;
  const lit = months[shown]!;
  const total = lit.cents.reduce((s, v) => s + v, 0);
  const own = months[picked]!;
  const kicker = category ? `${category.label} ${monthLong(lit.month)}` : t("rpt.ms_spend", { month: monthLong(lit.month) });
  const before = lit.previous ?? null;
  const year = own.month.slice(0, 4);
  const monthWord = monthLong(own.month).replace(/ \d{4}$/, "");

  const groups = parts
    .map((p, k) => ({ ...p, cents: own.cents[k]! }))
    .filter((r) => r.cents > 0)
    .sort((a, b) => Number(a.tint === null) - Number(b.tint === null) || b.cents - a.cents);
  const ownTotal = own.cents.reduce((s, v) => s + v, 0);
  const categoriesOf = (key: string) =>
    sm.categories
      .filter((c) => c.group === key)
      .map((c) => ({ id: c.category, label: c.label, cents: c.values[picked] ?? 0 }))
      .filter((c) => c.cents > 0)
      .sort((a, b) => b.cents - a.cents);
  const payeeHref = (name: string) => `#/transactions${query({ category: category!.category, merchant: name, from: `${own.month}-01`, to: monthEnd(own.month) })}`;
  const rowsHref = category ? `#/transactions${query({ category: category.category, from: `${own.month}-01`, to: monthEnd(own.month) })}` : null;

  return (
    <div className="ms ex" id={section.id}>
      <section className="panel panel-lime ms-panel" aria-label={section.title}>
        <header className="ms-head">
          <nav aria-label={t("rpt.ex_crumbs")}>
            <ol className="ex-crumbs">
              <li>{category || asked !== null ? <a href={stepHref(address, { m: null, c: null })}>{year}</a> : <span aria-current="true">{year}</span>}</li>
              {(category || asked !== null) && <li>{category ? <a href={stepHref(address, { c: null, m: own.month })}>{monthWord}</a> : <span aria-current="true">{monthWord}</span>}</li>}
              {category && (
                <li>
                  <span aria-current="true">{category.label}</span>
                </li>
              )}
            </ol>
          </nav>
        </header>
        <div className="ms-readout">
          <div>
            <p className="kicker ms-label">{kicker}</p>
            <HeroFigure text={answerMoney(total)} />
          </div>
          <ul className="ms-rows">
            {before !== null && (
              <li>
                <span>{monthLong(addMonths(lit.month, -12))}</span>
                <b className="num">{answerMoney(before)}</b>
              </li>
            )}
            {!category && lit.income !== null && (
              <li>
                <span>{t("rpt.strip_income")}</span>
                <b className="num">{answerMoney(lit.income)}</b>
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
          onPick={(i) => go({ m: sm.months[i]! })}
          onPart={(key) => setPart((was) => (was === key ? null : key))}
          label={category ? t("rpt.ex_category_chart", { name: category.label }) : t("rpt.ex_chart")}
        />
        {months.some((m) => (m.previous ?? 0) > 0) && (
          <p className="ex-key" aria-hidden="true">
            <i />
            {t("rpt.ex_last_year_key")}
          </p>
        )}
        <LiveReadout text={`${kicker} ${answerMoney(total)}`} />
      </section>
      {category ? (
        <section className="ms-list" aria-label={t("rpt.ex_payees_of", { name: category.label, month: monthLong(own.month) })}>
          <h3 className="list-title">{monthTitle(own.month)}</h3>
          <ul className="ms-groups ex-payees">
            {category.monthPayees[picked]!.map((p) => (
              <li key={p.name}>
                <a className="ex-payee" href={payeeHref(p.name)}>
                  <span className="ms-name">{p.name || t("rpt.sm_no_name")}</span>
                  <span className="ms-share">{tn(p.count, "rpt.ex_count_one", "rpt.ex_count_many")}</span>
                  <b className="num">{answerMoney(p.cents)}</b>
                </a>
              </li>
            ))}
            {category.otherMonthCents[picked]! !== 0 && (
              <li>
                <span className="ex-payee">
                  <span className="ms-name">{t("rpt.sm_other_payees")}</span>
                  <span className="ms-share" />
                  <b className="num">{answerMoney(category.otherMonthCents[picked]!)}</b>
                </span>
              </li>
            )}
          </ul>
          <p>
            <a href={rowsHref!}>{t("rpt.ex_rows")}</a>
          </p>
        </section>
      ) : (
        <section className="ms-list" aria-label={monthLong(own.month)}>
          <h3 className="list-title">{monthTitle(own.month)}</h3>
          <ul className="ms-groups">
            {groups.map((r) => {
              const open = part === r.key;
              // the bar is the row's share of the largest row, so the largest fills its track
              const largest = Math.max(1, ...groups.map((x) => x.cents));
              return (
                <li key={r.key}>
                  <button type="button" className="ms-group" aria-expanded={open} onClick={() => setPart(open ? null : r.key)}>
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
                      {categoriesOf(r.key).map((c) => (
                        <li key={c.id}>
                          <a href={stepHref(address, { c: c.id, m: own.month })}>{c.label}</a>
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
      )}
    </div>
  );
}

export const section: ReportSection = {
  id: "erittely",
  get title() {
    return t("rpt.page_explore");
  },
  order: 15,
  page: "reports",
  reports: ["cashflowMonths", "spendingMonths"],
  visible: (ctx) => ctx.meta.accounts.length > 0 && (ctx.data.spendingMonths?.categories.length ?? 0) > 0,
  open: true,
  Component: Explorer,
};
