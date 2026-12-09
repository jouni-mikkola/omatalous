// Decision: how much money there is to live on until the pay comes, and what the pay leaves once its bills are paid
import { useId } from "react";
import { daysBetween } from "@banking/core";
import { css } from "../../css.ts";
import { answerMoney, dayHeading, dayMonth, rowMoney } from "../../format.ts";
import { rangeText } from "../../format-range.ts";
import { t, tn } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";
import { type KnownRunway, RunwayParts } from "./RunwayParts.tsx";

type Front = NonNullable<DashboardData["front"]>;
type Row = Front["upcoming"]["rows"][number];
type Left = NonNullable<DashboardData["nyt"]>["left"];
type PayBlock = NonNullable<Front["upcoming"]["payday"]>;

/** The days the timeline spans: the 30 days of `front.upcoming`. */
const SPAN = 30;

/** Why there is no sum left on the payday, in a line's words. */
function leftUnknown(left: Extract<Left, { known: false }>): string {
  if (left.reason === "late") return t("home.tile_late");
  if (left.reason === "no-balance") return t("home.tile_no_balance");
  if (left.reason === "no-card-balance") return t("home.tile_no_card_balance");
  return t("home.tile_no_payday");
}

/** A list that runs short only because the everyday spending is expected on the checking accounts while a card is in use: told as the two figures, not as a shortfall. */
export function cardCovers(runway: KnownRunway): boolean {
  const { parts } = runway;
  // the sum is its parts, so a sum no lower than the accounts' own everyday spending means the balance holds every payment before
  // the payday, a card's bill and the purchases it holds included (`billedCents` leaves the accounts and stays a shortfall)
  return runway.leftCents < 0 && runway.leftCents >= -runway.everydayCents && (parts.cardBills.count > 0 || parts.pacedCards.count > 0 || parts.laterCards.count > 0);
}

/** The headline: the figure, the words under it and whether it is a shortfall. Every figure is a field of the answer. */
interface Answer {
  figure: string;
  line: string;
  short: boolean;
  note: string | null;
  runway: KnownRunway | null;
  days: number | null;
}

/** A shortfall under 50 cents is told to the cent so it never reads as 0 €. */
const shortSum = (cents: number) => (-cents < 50 ? rowMoney(-cents) : answerMoney(-cents));

function answerOf(data: DashboardData): Answer | null {
  const runway = data.home.runway?.leftOnPayday;
  if (runway?.known) {
    const date = dayMonth(runway.payday.date);
    if (cardCovers(runway)) {
      return { figure: answerMoney(runway.parts.balanceCents), line: t("home.hero_free", { date }), short: false, note: t("home.coming_card", { date, spend: answerMoney(-runway.parts.spending.cents), balance: answerMoney(runway.parts.balanceCents) }), runway, days: runway.days };
    }
    const short = runway.leftCents < 0;
    const range = Math.round(runway.lowCents / 100) === Math.round(runway.highCents / 100) ? null : rangeText(runway.lowCents, runway.highCents);
    return { figure: short ? shortSum(runway.leftCents) : answerMoney(runway.leftCents), line: t(short ? "home.hero_short" : "home.hero_left", { date }), short, note: range ? t("home.hero_range", { range }) : null, runway, days: runway.days };
  }
  const left = data.nyt?.left;
  if (!left) return null;
  // no range (a short history, a card connected later) but Käytettävissä is known: the sum left without the everyday spending
  if (left.known) {
    const short = left.leftCents < 0;
    return { figure: short ? shortSum(left.leftCents) : answerMoney(left.leftCents), line: t(short ? "home.hero_short" : "home.hero_left", { date: dayMonth(left.payday.date) }), short, note: null, runway: null, days: left.days };
  }
  return { figure: "–", line: leftUnknown(left), short: false, note: null, runway: null, days: null };
}

/** The pay and what its bills take of it, as one bar split in two. */
function PaySplit({ payday }: { payday: PayBlock }) {
  const share = payday.payCents > 0 ? Math.min(1, payday.billsCents / payday.payCents) : 1;
  const short = payday.leftCents < 0;
  return (
    <div className="hero-pay">
      <p className="kicker">{t("home.hero_pay", { date: dayMonth(payday.date) })}</p>
      <p className="hero-pay-fig home-pay-sum">
        <Figure text={rowMoney(payday.payCents)} size="m" />
      </p>
      <div className="hero-split" aria-hidden="true">
        <span className="hero-split-bills" ref={css({ width: `${share * 100}%` })} />
        {!short && <span className="hero-split-left" ref={css({ width: `${(1 - share) * 100}%` })} />}
      </div>
      <dl className="home-payday">
        <div data-row="bills">
          <dt>
            <span className="hero-key hero-key-bills" aria-hidden="true" />
            {t("home.payday_bills")}
          </dt>
          <dd>{rowMoney(-payday.billsCents)}</dd>
        </div>
        <div data-row="left" className={short ? "home-short" : undefined}>
          <dt>
            <span className="hero-key hero-key-left" aria-hidden="true" />
            {t("home.payday_left")}
          </dt>
          <dd>{rowMoney(payday.leftCents)}</dd>
        </div>
      </dl>
    </div>
  );
}

/** The next 30 days as a line: each payment a disc as large as its sum, the pay a flag. A picture of the agenda beside it, so hidden from a screen reader. */
function Timeline({ rows, today }: { rows: readonly Row[]; today: string }) {
  if (rows.length === 0) return null;
  const at = (date: string) => Math.max(0, Math.min(1, daysBetween(today, date) / SPAN)) * 100;
  const payments = rows.filter((r) => r.source !== "income" && r.cents !== null && r.cents < 0);
  const pay = rows.find((r) => r.source === "income");
  const largest = Math.max(1, ...payments.map((r) => -(r.cents ?? 0)));
  // the largest payments are named under the line, as many as stand a fifth of the line apart; the rest tell their name on hover
  const named = new Set<Row>();
  for (const r of [...payments].sort((a, b) => (a.cents ?? 0) - (b.cents ?? 0))) {
    if (named.size === 3) break;
    if ([...named].every((n) => Math.abs(at(n.date) - at(r.date)) >= 12)) named.add(r);
  }
  const side = (r: Row) => (at(r.date) < 12 ? " is-start" : at(r.date) > 88 ? " is-end" : "");
  return (
    <div className="hero-timeline" aria-hidden="true">
      <p className="kicker">{t("home.hero_timeline")}</p>
      <div className="tl">
        <div className="tl-axis" />
        {pay && (
          <div className="tl-pay" ref={css({ left: `${at(pay.date)}%` })}>
            <span className="tl-pay-label">
              {t("home.hero_timeline_pay")} {dayMonth(pay.date)}
            </span>
          </div>
        )}
        {payments.map((r, i) => {
          const size = Math.round(8 + 20 * Math.sqrt(-(r.cents ?? 0) / largest));
          return (
            <span key={`${i}:${r.date}:${r.name}`} className={named.has(r) ? "tl-dot is-named" : "tl-dot"} ref={css({ left: `${at(r.date)}%`, width: size, height: size })} title={`${dayMonth(r.date)} ${r.name} ${rowMoney(r.cents ?? 0)}`}>
              {named.has(r) && (
                <span className={`tl-name${side(r)}`}>
                  <b>{answerMoney(r.cents ?? 0)}</b>
                  {dayMonth(r.date)}
                </span>
              )}
            </span>
          );
        })}
      </div>
      <div className="tl-ends">
        <span>{dayHeading(today, today)}</span>
        <span>{dayHeading(rows.at(-1)!.date, today)}</span>
      </div>
    </div>
  );
}

/**
 * The first panel of Yhteenveto: what is left on the payday as one large figure (`home.runway`, else `nyt.left`), how it
 * adds up in a fold, the pay split into its bills and what they leave (`front.upcoming.payday`), and the next 30 days of
 * payments as a timeline. Every figure is a field of the answer; nothing is added up here.
 */
export function Payday({ data, today }: { data: DashboardData; today: string }) {
  const titleId = useId();
  const { front } = data;
  const answer = answerOf(data);
  if (!front || !answer) return null;
  const { payday, rows } = front.upcoming;
  return (
    <section className={`card home-hero${answer.short ? " home-short" : ""}`} aria-labelledby={titleId}>
      <div className="hero-main">
        <h2 id={titleId} className="kicker">
          {t("home.hero_kicker")}
          {answer.days !== null && <span className="hero-chip">{answer.days === 0 ? t("home.hero_today") : tn(answer.days, "home.hero_days_one", "home.hero_days_many")}</span>}
        </h2>
        <p className="hero-fig">
          <Figure text={answer.figure} size="l" />
        </p>
        <p className="hero-line">{answer.line}</p>
        {answer.note && <p className="hero-note">{answer.note}</p>}
        {answer.runway && (
          <details className="home-fold hero-fold">
            <summary>{t("home.hero_parts")}</summary>
            <RunwayParts runway={answer.runway} date={dayMonth(answer.runway.payday.date)} />
          </details>
        )}
      </div>
      {payday && <PaySplit payday={payday} />}
      <Timeline rows={rows} today={today} />
    </section>
  );
}
