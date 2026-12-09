// Decision: how the year went, in a few figures one at a time: what came in, what went out, where it went and what was left
import { addDays, getCategory, monthEnd } from "@banking/core";
import { type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { query } from "../../api.ts";
import { ErrorCard } from "../../components/ErrorCard.tsx";
import { HeroFigure } from "../../components/HeroFigure.tsx";
import { css } from "../../css.ts";
import { answerMoney, dateRange, monthLabel, monthLong, signedMoney } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { t } from "../../text.ts";
import type { Meta, ReportsData, Scope } from "../../types.ts";
import "../../styles/panel.css";
import "../../styles/year-story.css";

type Cashflow = ReportsData["cashflowMonths"];
type Spending = ReportsData["spendingMonths"];
type Balances = ReportsData["balances"];

/** The most categories the third card lists. */
const LISTED = 6;
/** A swipe shorter than this many pixels is a tap. */
const SWIPE = 48;

interface Bar {
  month: string;
  cents: number;
  /** The month has not ended or the data does not cover it from its 1st: drawn lighter and left out of the card's figure. */
  partial: boolean;
}

/** The months as columns, a negative one hanging under the axis. The pointer or a tap on a column names it in the line above. */
function Bars({ bars, name, signed = false }: { bars: readonly Bar[]; name: string; signed?: boolean }) {
  const [picked, setPicked] = useState<number | null>(null);
  const reach = Math.max(1, ...bars.map((b) => Math.abs(b.cents)));
  const text = (b: Bar) => `${monthLong(b.month)} ${signed ? signedMoney(b.cents) : answerMoney(b.cents)}`;
  return (
    <div className="ys-chart">
      <p className="ys-read" aria-live="polite">
        {picked === null ? " " : text(bars[picked]!)}
      </p>
      <div className="ys-bars" role="group" aria-label={name} onPointerLeave={(e) => e.pointerType === "mouse" && setPicked(null)}>
        {bars.map((b, i) => (
          <button
            key={b.month}
            type="button"
            className="ys-col"
            data-lit={picked === i ? "" : undefined}
            data-partial={b.partial ? "" : undefined}
            aria-label={text(b)}
            aria-pressed={picked === i}
            onPointerEnter={(e) => e.pointerType === "mouse" && setPicked(i)}
            onClick={() => setPicked(picked === i ? null : i)}
          >
            <span className="ys-up">{b.cents >= 0 && <span className="ys-bar" ref={css({ "--v": Math.abs(b.cents) / reach })} />}</span>
            {signed && <span className="ys-down">{b.cents < 0 && <span className="ys-bar ys-neg" ref={css({ "--v": Math.abs(b.cents) / reach })} />}</span>}
          </button>
        ))}
      </div>
      <div className="ys-ticks" aria-hidden="true">
        {bars.map((b) => (
          <span key={b.month}>{monthLabel(b.month).slice(0, 1)}</span>
        ))}
      </div>
    </div>
  );
}

/** What is bought: the consumption categories, so loan repayments, card bills, interest and cash withdrawals are not "where the money went". */
const consumption = (spending: Spending) => spending.categories.filter((c) => c.totalCents > 0 && getCategory(c.category).kind === "expense" && c.category !== "cash");

/** The largest consumption categories as ruled rows with a bar each, in the colour the category has on every page. */
function Categories({ spending }: { spending: Spending }) {
  const rows = consumption(spending).slice(0, LISTED);
  const reach = Math.max(1, ...rows.map((c) => c.totalCents));
  return (
    <ul className="ys-cats">
      {rows.map((c, i) => (
        <li key={c.category} data-lit={i === 0 ? "" : undefined}>
          <span className="ys-cat-name">
            <i className="ys-dot" data-tint={c.tint ?? undefined} aria-hidden="true" />
            {c.label}
          </span>
          <b className="ys-cat-sum">{answerMoney(c.totalCents)}</b>
          <span className="ys-track" aria-hidden="true">
            <span className="ys-fill" data-tint={c.tint ?? undefined} ref={css({ "--v": c.totalCents / reach })} />
          </span>
        </li>
      ))}
    </ul>
  );
}

interface CardOf {
  id: string;
  tone: "ink" | "sand" | "teal" | "lime";
  kicker: string;
  hero: string;
  bad?: boolean;
  line: string;
  chart: ReactNode;
}

/**
 * What the household owes (cards and loans) at each month end and since the first day the accounts are known: the balances answer's
 * totals less its totals after debts, so nothing is read off the rows here. Null without a known start and end.
 */
function debtOf(balances: Balances, today: string): { bars: Bar[]; changeCents: number; startCents: number; start: string; nowCents: number } | null {
  const owed = (held: number | null | undefined, net: number | null | undefined) => (held == null || net == null ? null : held - net);
  const days = balances.daily.cents.map((held, i) => owed(held, balances.netWorth.cents[i]));
  const first = days.findIndex((c) => c !== null);
  const nowCents = days.at(-1);
  if (first < 0 || nowCents == null) return null;
  const startCents = days[first]!;
  const bars = balances.months.flatMap((month, i): Bar[] => {
    const cents = owed(balances.total[i], balances.accountsLessDebt[i]);
    return cents === null ? [] : [{ month, cents, partial: month === today.slice(0, 7) }];
  });
  return { bars, changeCents: nowCents - startCents, startCents, start: addDays(balances.daily.from, first), nowCents };
}

/** The cards of the year from the answers: nothing is added up here, the figures are the answers' own. */
function cardsOf(year: string, meta: Meta, cashflow: Cashflow, spending: Spending, balances: Balances): CardOf[] {
  const intro: CardOf = { id: "year", tone: "ink", kicker: t("story.year"), hero: year, line: dateRange(`${year}-01-01`, meta.today, meta.today), chart: null };
  const totals = cashflow.completeTotals;
  const counted = cashflow.months.filter((m) => m.complete);
  if (!totals || counted.length === 0) return [intro];
  const span = dateRange(`${counted[0]!.month}-01`, monthEnd(counted.at(-1)!.month), meta.today);
  const bars = (pick: (m: Cashflow["months"][number]) => number | null): Bar[] =>
    cashflow.months.flatMap((m) => {
      const cents = pick(m);
      return cents === null ? [] : [{ month: m.month, cents, partial: !m.complete }];
    });
  const top = consumption(spending)[0];
  const debt = debtOf(balances, meta.today);
  const cards: CardOf[] = [
    intro,
    { id: "income", tone: "sand", kicker: t("story.income"), hero: answerMoney(totals.incomeCents), line: span, chart: <Bars bars={bars((m) => m.incomeCents)} name={t("story.months_of", { name: t("story.income") })} /> },
    { id: "spend", tone: "teal", kicker: t("story.spent"), hero: answerMoney(totals.spendCents), line: `${span} · ${t("story.spent_of")}`, chart: <Bars bars={bars((m) => m.spendCents)} name={t("story.months_of", { name: t("story.spent") })} /> },
  ];
  if (top) cards.push({ id: "where", tone: "lime", kicker: top.label, hero: answerMoney(top.totalCents), line: t("story.largest"), chart: <Categories spending={spending} /> });
  if (debt && debt.bars.length > 0) {
    const line = t("story.debt_line", { start: dateRange(debt.start, debt.start, meta.today), from: answerMoney(debt.startCents), now: answerMoney(debt.nowCents) });
    cards.push({ id: "debt", tone: "sand", kicker: t("story.debt"), hero: signedMoney(debt.changeCents), bad: debt.changeCents > 0, line, chart: <Bars bars={debt.bars} name={t("story.months_of", { name: t("story.debt") })} /> });
  }
  cards.push({ id: "net", tone: "ink", kicker: t("story.net"), hero: signedMoney(totals.netCents), bad: totals.netCents < 0, line: span, chart: <Bars bars={bars((m) => m.netCents)} name={t("story.months_of", { name: t("story.net") })} signed /> });
  return cards;
}

/** Vuosi: the year as full-height cards, one figure and one picture each. Arrows, the arrow keys and a swipe step; Esc and the cross return to Raportit. */
export function YearStory({ meta, scope }: { meta: Meta; scope: Scope }) {
  const year = meta.today.slice(0, 4);
  const path = `/api/reports${query({ from: `${year}-01-01`, to: meta.today, scope, reports: "cashflowMonths,spendingMonths,balances" })}`;
  const { data, error, reload } = useApi<ReportsData>(path);
  const [at, setAt] = useState(0);
  const swipeFrom = useRef<number | null>(null);
  const cards = data ? cardsOf(year, meta, data.cashflowMonths, data.spendingMonths, data.balances) : [];
  const step = useCallback((by: number) => setAt((i) => Math.min(Math.max(i + by, 0), Math.max(cards.length - 1, 0))), [cards.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "Escape") window.location.hash = "#/reports";
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);
  if (error && !data) return <ErrorCard message={error} onRetry={reload} />;
  if (!data) return <div className="ys" aria-busy="true" aria-label={t("story.loading")} />;
  const card = cards[at]!;
  const onUp = (e: PointerEvent) => {
    const from = swipeFrom.current;
    swipeFrom.current = null;
    if (from !== null && Math.abs(e.clientX - from) >= SWIPE) step(e.clientX < from ? 1 : -1);
  };
  const arrow = (d: string) => (
    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
  return (
    <section className="ys" aria-roledescription="carousel" aria-label={t("story.name", { year })}>
      <div className={`panel panel-${card.tone} ys-card`} key={card.id} onPointerDown={(e) => (swipeFrom.current = e.clientX)} onPointerUp={onUp} onPointerCancel={() => (swipeFrom.current = null)}>
        <div className="ys-top">
          <ol className="ys-progress" aria-hidden="true">
            {cards.map((c, i) => (
              <li key={c.id} data-done={i <= at ? "" : undefined} />
            ))}
          </ol>
          <a className="ys-close" href="#/reports" aria-label={t("ui.close")}>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l14 14M19 5L5 19" />
            </svg>
          </a>
        </div>
        <p className="kicker">{card.kicker}</p>
        <HeroFigure text={card.hero} bad={card.bad} />
        <p className="ys-line">{card.line}</p>
        {card.chart}
        <div className="ys-foot">
          <button type="button" className="ys-step" onClick={() => step(-1)} disabled={at === 0} aria-label={t("story.prev")}>
            {arrow("M15 5l-7 7 7 7")}
          </button>
          <span className="ys-count">{t("story.count", { n: at + 1, total: cards.length })}</span>
          <button type="button" className="ys-step" onClick={() => step(1)} disabled={at === cards.length - 1} aria-label={t("story.next")}>
            {arrow("M9 5l7 7-7 7")}
          </button>
        </div>
      </div>
    </section>
  );
}
