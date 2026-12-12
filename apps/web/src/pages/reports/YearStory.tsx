// Decision: how the year went, in a few figures one at a time: what came in, what went out, where it went and what was left
import { addMonthsToDate, getCategory, monthEnd } from "@banking/core";
import { type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { query } from "../../api.ts";
import { ErrorCard } from "../../components/ErrorCard.tsx";
import { HeroFigure } from "../../components/HeroFigure.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { css } from "../../css.ts";
import { type YearCardInput, yearCardsOf } from "../../extensions.ts";
import { answerMoney, date, dateRange, monthLabel, monthLong, percent, shareText, signedMoney } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { t } from "../../text.ts";
import type { Meta, ReportsData, Scope } from "../../types.ts";
import { StoryWait } from "./StoryWait.tsx";
import { FIXED_CARD_MIN, FixedList, PurchaseList, type YearFacts } from "./YearPayees.tsx";
import "../../styles/panel.css";
import "../../styles/year-story.css";

type Cashflow = ReportsData["cashflowMonths"];
type Spending = ReportsData["spendingMonths"];
type Balances = ReportsData["balances"];

/** The most categories the third card lists. */
const LISTED = 6;
/** A swipe shorter than this many pixels is a tap. */
const SWIPE = 48;
/** The year before is offered when it has this many complete months. */
const SWITCH_MONTHS = 3;
/** A month's sum within this many cents of last year's is said to be about the same. */
const SAME_CENTS = 5000;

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

/** A month's sum of the year, set against last year's when that year has complete months enough; both are monthly means of complete months. */
function perMonth(cents: number, lastCents: number | null): string {
  const sum = answerMoney(cents);
  if (lastCents === null) return t("story.per_month", { sum });
  const diff = cents - lastCents;
  if (Math.abs(diff) < SAME_CENTS) return t("story.per_month_same", { sum });
  return t(diff > 0 ? "story.per_month_more" : "story.per_month_less", { sum, diff: answerMoney(Math.abs(diff)) });
}

/** The sentence ended, unless the date range already ends in a full stop. */
const stop = (text: string): string => (text.endsWith(".") ? text : `${text}.`);

interface CardOf {
  id: string;
  tone: "ink" | "sand" | "teal" | "lime";
  kicker: string;
  hero: string;
  bad?: boolean;
  line: string;
  chart: ReactNode;
}

/** What the household owes at each month end, from the balances answer's `owed`; the month in progress is drawn lighter. */
function debtBars(balances: Balances, today: string): Bar[] {
  return balances.months.flatMap((month, i): Bar[] => {
    const cents = balances.owed[i];
    return cents == null ? [] : [{ month, cents, partial: month === today.slice(0, 7) }];
  });
}

/** The cards of the year from the answers: nothing is added up here, the figures are the answers' own. `switcher` is the choice of year the first card carries. */
function cardsOf(year: string, meta: Meta, cashflow: Cashflow, last: Cashflow["completeTotals"], spending: Spending, balances: Balances, facts: YearFacts, switcher: ReactNode): CardOf[] {
  const running = year === meta.today.slice(0, 4);
  const totals = cashflow.completeTotals;
  const counted = cashflow.months.filter((m) => m.complete);
  const noMonths = (months: readonly string[]) => months.map((m) => monthLong(m).replace(/ \d{4}$/, ""));
  if (!totals || counted.length === 0) return [{ id: "year", tone: "ink", kicker: t("story.year"), hero: year, line: dateRange(`${year}-01-01`, running ? meta.today : `${year}-12-31`, meta.today), chart: switcher }];
  // every sum counts the complete months only: the period is the days they cover, said the same on every card, and the intro says which months are not in it and why
  const span = dateRange(`${counted[0]!.month}-01`, monthEnd(counted.at(-1)!.month), meta.today);
  const leftOut = cashflow.months.filter((m) => !m.complete && m.month > counted[0]!.month && m.month < counted.at(-1)!.month).map((m) => m.month);
  const inProgress = running ? cashflow.months.filter((m) => !m.complete && m.month === meta.today.slice(0, 7)).map((m) => m.month) : [];
  // the first month after the months whose card purchases sit in card bills only: the categories are short of them before it
  const gapFrom = spending.cardGapMonths.length > 0 ? spending.months.find((m) => m > spending.cardGapMonths.at(-1)!) : undefined;
  const notes = [leftOut.length > 0 ? t("story.without", { months: noMonths(leftOut).join(", ") }) : "", ...inProgress.map((m) => t("story.running", { month: noMonths([m])[0]! })), gapFrom ? t("story.card_gap", { date: date(`${gapFrom}-01`, meta.today) }) : ""].filter(Boolean);
  const intro: CardOf = { id: "year", tone: "ink", kicker: t("story.year"), hero: year, line: [notes.length > 0 ? stop(span) : span, ...notes].join(" "), chart: switcher };
  const monthly = (cents: number) => Math.round(cents / totals.months);

  const bars = (pick: (m: Cashflow["months"][number]) => number | null): Bar[] =>
    cashflow.months.flatMap((m) => {
      const cents = pick(m);
      return cents === null ? [] : [{ month: m.month, cents, partial: !m.complete }];
    });
  const top = consumption(spending)[0];
  // the share is the answer's own printed share of the spending, so it says what Rahan käyttö says
  const topShare = spending.shares.leading.find((c) => c.category === top?.category)?.shareUnits;
  const debt = balances.owedChange;
  const debtMonths = debtBars(balances, meta.today);
  const cards: CardOf[] = [
    intro,
    { id: "income", tone: "sand", kicker: t("story.income"), hero: answerMoney(totals.incomeCents), line: perMonth(totals.averageIncomeCents, last && last.averageIncomeCents), chart: <Bars bars={bars((m) => m.incomeCents)} name={t("story.months_of", { name: t("story.income") })} /> },
    { id: "spend", tone: "teal", kicker: t("story.spent"), hero: answerMoney(totals.grossSpendCents), line: perMonth(monthly(totals.grossSpendCents), last && Math.round(last.grossSpendCents / last.months)), chart: <Bars bars={bars((m) => m.grossSpendCents)} name={t("story.months_of", { name: t("story.spent") })} /> },
  ];
  if (top && topShare !== undefined) cards.push({ id: "where", tone: "lime", kicker: top.label, hero: answerMoney(top.totalCents), line: t("story.category_line", { share: shareText(topShare) }), chart: <Categories spending={spending} /> });
  const biggest = facts.largest[0];
  // one figure is on one card: a purchase that is the whole of the largest category is already the card before
  if (biggest && biggest.cents !== top?.totalCents && facts.consumptionCents > 0) {
    const share = biggest.cents / facts.consumptionCents;
    cards.push({ id: "biggest", tone: "teal", kicker: t("story.biggest"), hero: answerMoney(biggest.cents), line: t("story.biggest_line", { merchant: biggest.merchant, date: date(biggest.date, meta.today), share: percent(share, share < 0.1 ? 1 : 0) }), chart: <PurchaseList facts={facts} today={meta.today} /> });
  }
  if (facts.monthly.length >= FIXED_CARD_MIN) cards.push({ id: "fixed", tone: "lime", kicker: t("story.fixed"), hero: answerMoney(facts.monthlyNowCents), line: t("story.fixed_line", { count: facts.monthly.length, year: answerMoney(facts.monthlyNowCents * 12) }), chart: <FixedList facts={facts} /> });
  // a series that began less than six months ago says what the feed brought in, not how the debt moved: no card
  if (debt && debtMonths.length > 0 && debt.from <= addMonthsToDate(meta.today, -6)) {
    const line = t("story.debt_line", { start: dateRange(debt.from, debt.from, meta.today), from: answerMoney(debt.startCents), now: answerMoney(debt.nowCents) });
    cards.push({ id: "debt", tone: "sand", kicker: t("story.debt"), hero: signedMoney(debt.cents), bad: debt.cents > 0, line, chart: <Bars bars={debtMonths} name={t("story.months_of", { name: t("story.debt") })} /> });
  }
  cards.push({ id: "net", tone: "ink", kicker: t("story.net"), hero: signedMoney(totals.grossNetCents), bad: totals.grossNetCents < 0, line: totals.incomeCents <= 0 ? t("story.net_line") : t(totals.financedCents > 0 ? "story.net_share_credit" : "story.net_share", { share: percent(totals.grossSpendCents / totals.incomeCents), financed: answerMoney(totals.financedCents) }), chart: <Bars bars={bars((m) => m.grossNetCents)} name={t("story.months_of", { name: t("story.net") })} signed /> });
  return cards;
}

/** Vuosi: the year as full-height cards, one figure and one picture each. Arrows, the arrow keys and a swipe step; Esc and the cross return to Raportit. */
export function YearStory({ meta, scope }: { meta: Meta; scope: Scope }) {
  const thisYear = meta.today.slice(0, 4);
  const lastYear = String(Number(thisYear) - 1);
  const [year, setYear] = useState(thisYear);
  const path = `/api/reports${query({ from: `${year}-01-01`, to: year === thisYear ? meta.today : `${year}-12-31`, scope, reports: "cashflowMonths,spendingMonths,balances,yearFacts" })}`;
  const { data, error, reload } = useApi<ReportsData>(path);
  // the year before is a choice once it has complete months enough to tell a year by
  const before = useApi<ReportsData>(`/api/reports${query({ from: `${lastYear}-01-01`, to: `${lastYear}-12-31`, scope, reports: "cashflowMonths" })}`).data;
  // the running year is told against last year's months when they are enough to tell a year by
  const lastTotals = year === thisYear && before && before.cashflowMonths.completeTotals && before.cashflowMonths.completeTotals.months >= SWITCH_MONTHS ? before.cashflowMonths.completeTotals : null;
  const switcher = before && before.cashflowMonths.months.filter((m) => m.complete).length >= SWITCH_MONTHS ? (
      <div className="ys-switch">
        <Segmented<string> label={t("story.switch")} value={year} options={[{ value: lastYear, label: lastYear }, { value: thisYear, label: thisYear }]} onChange={setYear} />
      </div>
    )
    : null;
  // the cards an add-on module adds follow the cards of the year; the year's answer is not waited for, a module that fails adds none
  const [added, setAdded] = useState<CardOf[]>([]);
  useEffect(() => {
    const input: YearCardInput = { year, from: `${year}-01-01`, to: year === thisYear ? meta.today : `${year}-12-31`, scope };
    let current = true;
    setAdded([]);
    void yearCardsOf(input).then((list) => current && setAdded(list.map(({ extensionId, card }) => ({ ...card, id: `${extensionId}:${card.id}` }))));
    return () => {
      current = false;
    };
  }, [year, thisYear, scope, meta.today]);
  const [at, setAt] = useState(0);
  const swipeFrom = useRef<number | null>(null);
  const cards = data ? [...cardsOf(year, meta, data.cashflowMonths, lastTotals, data.spendingMonths, data.balances, data.yearFacts, switcher), ...added] : [];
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
  if (!data) return <StoryWait />;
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
      <div className={`panel panel-${card.tone} ys-card`} data-card={card.id} key={card.id} onPointerDown={(e) => (swipeFrom.current = e.clientX)} onPointerUp={onUp} onPointerCancel={() => (swipeFrom.current = null)}>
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
