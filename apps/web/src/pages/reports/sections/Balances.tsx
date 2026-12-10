// Decision: is the money on the accounts growing against what is owed on the cards, and which account or card moved
import type { LoansReport } from "@banking/core";
import { useState } from "react";
import { HoldingsMonths, type HoldingsMonth } from "../../../charts/forms/HoldingsMonths.tsx";
import { LiveReadout } from "../../../charts/kit/Readout.tsx";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { useAddLoan } from "../../../components/loans/use-add-loan.tsx";
import { debtsWithoutBalance } from "../../../components/net-label.ts";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { Table } from "../../../components/table/Table.tsx";
import { Notice } from "../../../components/ui/Notice.tsx";
import { Segmented } from "../../../components/ui/Segmented.tsx";
import { answerMoney, date, monthLabel, monthLong, money } from "../../../format.ts";
import { SETTINGS_ANCHOR, settingsHash } from "../../../routes.ts";
import { figureName, t, tn } from "../../../text.ts";
import { FigureRow } from "../holdings/FigureRow.tsx";
import { HoldingPanels, type HoldingSide } from "../holdings/HoldingPanels.tsx";
import { OpenDebts } from "../holdings/OpenDebts.tsx";
import { BALANCES_ID } from "./ids.ts";
import { listsLoans } from "./Loans.tsx";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-months.css";
import "../../../styles/statement.css";

type Span = "6" | "12";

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

/**
 * Varat ja velat: the money on the accounts above one axis and the debt on the cards below it, a column for each of the last 6 or 12
 * month ends (today's for the running month), the readout above naming the lit month's figures and the lists of the accounts and
 * cards under it with what each moved in 90 days. A click on a bar leaves the other side's lists out. The loans are added here, also by
 * a viewer with no account, whose panel has nothing else. Every figure is the answer's own; the net figure is told only while every debt
 * has its balance. An account with no balance has no column and no row of figures; when no account has one, a notice names where it is typed.
 */
function Balances({ ctx }: SectionProps) {
  const r = ctx.data.balances;
  const h = r.holdings;
  const adding = useAddLoan(ctx.meta, ctx.sayLoan);
  const [span, setSpan] = useState<Span>("12");
  const [month, setMonth] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [side, setSide] = useState<HoldingSide>(null);

  // from the first month the accounts are known: the months before it are no part of the picture
  const all = r.months.map((m, i) => ({ month: m, cash: r.total[i] ?? null, debt: r.cardDebt[i] ?? null, net: r.accountsLessDebt[i] ?? null }));
  const first = all.findIndex((m) => m.cash !== null);
  const known = first < 0 ? [] : all.slice(first);
  const shown = known.slice(-Number(span));
  const drawn = shown.length >= 2;
  const last = r.months.at(-1);
  const months: HoldingsMonth[] = shown.map((m) => ({
    month: m.month,
    tick: monthLabel(m.month),
    name: `${monthLong(m.month)}: ${m.cash === null ? "–" : answerMoney(m.cash)}${m.debt === null ? "" : `, ${t("home.num_cards")} ${answerMoney(m.debt)}`}`,
    cash: m.cash,
    debt: m.debt,
  }));
  const picked = Math.max(0, month !== null ? shown.findIndex((m) => m.month === month) : shown.length - 1);
  const lit = shown[hovered ?? picked];
  const lacking = debtsWithoutBalance(h);
  const owes = (h.debtCents ?? 0) > 0 && lacking === 0;
  const hasDebt = shown.some((m) => m.debt !== null);
  // the cards are in the books from their first row: a month before it with money known has no card debt in the chart, though a card may have been owed
  const cardGap = r.cardsFrom !== null && hasDebt && shown.some((m) => m.debt === null && m.cash !== null);
  const kicker = lit ? (lit.month === last ? t("holdings.assets_today") : t("holdings.assets_at", { month: monthLong(lit.month) })) : "";
  const cashText = lit?.cash == null ? "–" : answerMoney(lit.cash);
  const table = (
    <Table
      caption={t("rpt.page_balances")}
      rows={shown}
      rowKey={(m) => m.month}
      search={false}
      columns={[
        { key: "month", label: t("rpt.month"), kind: "text", rowHead: true, cell: (m) => monthLong(m.month) },
        { key: "cash", label: t("holdings.assets"), kind: "money", main: true, cell: (m) => (m.cash === null ? "–" : money(m.cash, false)) },
        ...(hasDebt ? [{ key: "debt", label: t("home.num_cards"), kind: "money" as const, cell: (m: (typeof shown)[number]) => (m.debt === null ? "–" : money(m.debt, false)) }] : []),
      ]}
    />
  );
  return (
    <div className="ms" id={section.id}>
      <section className="panel panel-sand ms-panel" aria-label={t("rpt.page_balances")}>
        <header className="ms-head">
          <h2 className="finding">{t("rpt.page_balances")}</h2>
          {drawn && (
            <Segmented
              label={t("holdings.span")}
              value={span}
              onChange={(next) => {
                setSpan(next);
                setMonth(null);
              }}
              options={[
                { value: "6", label: t("holdings.span_6") },
                { value: "12", label: t("holdings.span_12") },
              ]}
            />
          )}
          {adding.opener}
        </header>
        {ctx.loanSaid && (
          <p className="loan-said" role="status">
            {ctx.loanSaid}
          </p>
        )}
        {adding.form}
        {drawn && lit && (
          <>
            <div className="ms-readout">
              <div>
                <p className="kicker ms-label">{kicker}</p>
                <HeroFigure text={cashText} bad={(lit.cash ?? 0) < 0} />
              </div>
              <ul className="ms-rows">
                {hasDebt && (
                  <li>
                    <span>{t("home.num_cards")}</span>
                    <b className="num">{lit.debt === null ? "–" : answerMoney(lit.debt)}</b>
                  </li>
                )}
                {lacking > 0 && (
                  <li>
                    <span>{t("holdings.other_debts")}</span>
                    <b className="num">{tn(lacking, "holdings.other_debts_one", "holdings.other_debts_many")}</b>
                  </li>
                )}
                {owes && (
                  <li>
                    <span>{figureName("netWorth")}</span>
                    <b className="num">{lit.net === null ? "–" : answerMoney(lit.net)}</b>
                  </li>
                )}
              </ul>
            </div>
            <HoldingsMonths
              months={months}
              picked={picked}
              hovered={hovered}
              side={side}
              onHover={setHovered}
              onPick={(i) => setMonth(shown[i]!.month)}
              onSide={(next) => setSide((was) => (was === next ? null : next))}
              label={t("holdings.chart")}
            />
            {cardGap && <p className="muted">{t("holdings.cards_from", { date: date(r.cardsFrom!) })}</p>}
            <LiveReadout text={`${kicker} ${cashText}`} />
          </>
        )}
      </section>
      {drawn && <ChartWithTable chart={null} title={t("table.folded_months")} rows={shown.length} table={table} />}
      {/* accounts with no balance (a statement file brings none) have nothing to draw: say where a balance is typed */}
      {r.accounts.length === 0 && ctx.meta.accounts.length > 0 && (
        <Notice>
          {t("holdings.no_balance")} <a href={settingsHash("banks", SETTINGS_ANCHOR.accounts)}>{t("holdings.no_balance_link")}</a>
        </Notice>
      )}
      {/* a viewer with no account has nothing more here */}
      {r.accounts.length > 0 && <HoldingPanels holdings={h} meta={ctx.meta} loansListed={listsLoans(ctx.data.loans)} changes={r.rowChanges} side={side} whole={ctx.scope === "household"} />}
      <OpenDebts open={ctx.data.loans.open} />
      <EndedCredits ended={ctx.data.loans.ended} />
    </div>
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
