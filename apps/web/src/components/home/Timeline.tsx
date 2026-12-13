// Decision: is the balance enough for what is coming, and what moved it on any day
import { type ReactNode, useState } from "react";
import { TimelineChart } from "../../charts/forms/TimelineChart.tsx";
import { css } from "../../css.ts";
import { Figure } from "../Figure.tsx";
import { LiveReadout } from "../../charts/kit/Readout.tsx";
import { dayHeading, dayMonth, rowMoney, answerMoney } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { HeroFigure } from "../HeroFigure.tsx";
import { Segmented } from "../ui/Segmented.tsx";

// A forecast is approximate, but even a cent below zero is a shortfall.
const balanceText = (cents: number) => cents !== 0 && Math.abs(cents) < 100 ? rowMoney(cents) : answerMoney(cents);

type Span = "1" | "2" | "3";
/** The days back each choice of the switch shows. */
const SPAN_DAYS: Record<Span, number> = { "1": 30, "2": 60, "3": 90 };

/**
 * Yhteenveto's page: the checking accounts' balance as one line from up to 90 days back to 30 ahead (`timeline`). The
 * readout above it is fixed: the figure and the day's own rows, today's when the pointer is away, the day under the
 * pointer, a touch or the arrow keys otherwise. The switch picks how far back the line starts. With `withCard` the line is the
 * balance less the cards' debt, from the first day every card's balance is known. The lowest day ahead is the one marked dot.
 */
export function Timeline({ timeline, today, stamp, withCard, onWithCard, children }: { children: ReactNode; timeline: NonNullable<DashboardData["timeline"]>; today: string; stamp: string | null; withCard: boolean; onWithCard: (on: boolean) => void }) {
  const [span, setSpan] = useState<Span>("2");
  const [at, setAt] = useState<number | null>(null);
  const all = timeline.days;
  // the last booked day: today, or the newest row's day when the data stops before it
  const end = all.filter((d) => !d.forecast).at(-1)!.date;
  const first = Math.max(0, all.findIndex((d) => d.date === end) - SPAN_DAYS[span]);
  const hasCard = all.find((d) => d.date === end)?.withCardCents != null;
  const shown = all.slice(first);
  const days = withCard && hasCard ? shown.flatMap((d) => (d.withCardCents === null ? [] : [{ ...d, cents: d.withCardCents, rangeCents: d.rangeCents && (d.rangeCents.map((c) => c + d.withCardCents! - d.cents) as [number, number]) }])) : shown;
  const card = withCard && hasCard;
  const low = card ? timeline.cardLow : timeline.low;
  const lowAt = low && low.date > end ? days.findIndex((d) => d.date === low.date) : -1;
  const lowCents = card ? low?.withCardCents : low?.cents;
  const crossing = low?.negativeOn;
  const negative = crossing && crossing > end && days.find((d) => d.date === end)!.cents >= 0 ? crossing : null;
  const todayAt = days.findIndex((d) => d.date === end);
  const picked = at !== null && at < days.length ? at : null;
  const day = days[picked ?? todayAt]!;
  const key = day.date === today ? "home.tl_label_today" : day.forecast ? "home.tl_label_future" : "home.tl_label_past";
  const label = t(card && !day.forecast ? "home.tl_label_card" : key, { date: dayHeading(day.date, today) });
  // after today a day is a range, so its figure says the two ends beside it
  const rangeText = (range: [number, number] | null) => (range && range[0] !== range[1] ? t("home.tl_range", { from: balanceText(range[0]), to: balanceText(range[1]) }) : null);
  const dayRange = day.forecast ? rangeText(day.rangeCents) : null;
  const pickDate = (date: string) => {
    const index = days.findIndex((d) => d.date === date);
    setAt(index < 0 || index === picked ? null : index);
  };
  return (
    <section className="panel panel-ink timeline" aria-label={t("nav.overview")}>
      <header className="tl-head">
        <div>
          <h2 className="finding">{t("nav.overview")}</h2>
          {stamp && <p className="sync-stamp">{stamp}</p>}
        </div>
      </header>
      <div className="tl-readout">
        <div className="tl-balance">
          <p className="kicker tl-label">{label}</p>
          <HeroFigure text={balanceText(day.cents)} bad={day.cents < 0} />
          {dayRange && <p className="tl-range-text">{dayRange}</p>}
        </div>
        <ul className="tl-rows">
          {day.rows.map((r, i) => (
            <li key={`${i}:${r.name}`} className={(r.cents ?? 0) > 0 || (r.cents === null && day.pay) ? "is-in" : undefined}>
              <span>{r.name}</span>
              <b className="num">{r.cents === null ? "–" : rowMoney(r.cents)}</b>
            </li>
          ))}
          {day.more.count > 0 && (
            <li>
              <span>{tn(day.more.count, "home.tl_more_one", "home.tl_more_many")}</span>
              <b className="num">{rowMoney(day.more.cents)}</b>
            </li>
          )}
        </ul>
      </div>
      {children}
      <div className="tl-switches">
        {hasCard && (
          <Segmented
            label={t("home.tl_view")}
            value={withCard ? "card" : "accounts"}
            onChange={(next) => {
              onWithCard(next === "card");
              setAt(null);
            }}
            options={[
              { value: "accounts", label: t("home.tl_view_accounts") },
              { value: "card", label: t("home.tl_view_card") },
            ]}
          />
        )}
        <Segmented
          label={t("home.tl_span")}
          value={span}
          onChange={(next) => {
            setSpan(next);
            setAt(null);
          }}
          options={[
            { value: "1", label: t("home.tl_span_1") },
            { value: "2", label: t("home.tl_span_2") },
            { value: "3", label: t("home.tl_span_3") },
          ]}
        />
      </div>
      <TimelineChart days={days} today={todayAt} at={picked} onAt={setAt} label={t("home.tl_chart")} low={lowAt >= 0 ? lowAt : null} />
      {low && lowCents != null && lowAt >= 0 && (
        <div className="tl-outlook">
          <div className="tl-points">
            {negative && negative !== low.date && (
              <button type="button" className="tl-point" aria-pressed={day.date === negative} onClick={() => pickDate(negative)}>
                <span>{t("home.tl_negative")}</span>
                <strong>{dayMonth(negative)}</strong>
              </button>
            )}
            <button type="button" data-figure="low" className={lowCents < 0 ? "tl-point is-bad" : "tl-point"} aria-expanded={day.date === low.date} aria-pressed={day.date === low.date} onClick={() => pickDate(low.date)}>
              <span>{t(lowCents < 0 && negative === low.date ? "home.tl_negative_date" : "home.tl_low_date", { date: dayMonth(low.date) })}</span>
              <Figure text={balanceText(lowCents)} size="m" />
              {low.missingIncome && <span>{t("home.tl_missing")}</span>}
            </button>
          </div>
          {picked === lowAt && (low.paymentsCents > 0 || low.everydayCents > 0 || low.incomingCents > 0 || low.missingIncome) && (
            <div className="tl-split">
              <div className="tl-strip" aria-hidden="true">
                <i ref={css({ "flex-grow": low.paymentsCents })} />
                <i ref={css({ "flex-grow": low.everydayCents })} />
              </div>
              <div className="tl-key">
                {low.paymentsCents > 0 && <span className="tl-payments">{t(card ? "home.tl_unreserved" : "home.tl_payments")} <b>{rowMoney(low.paymentsCents)}</b></span>}
                {low.everydayCents > 0 && <span className="tl-everyday">{t("home.tl_everyday")} <b>{rowMoney(low.everydayCents)}</b></span>}
                {low.incomingCents > 0 && <span>{t("home.tl_incoming")} <b>+{rowMoney(low.incomingCents)}</b></span>}
              </div>
            </div>
          )}
        </div>
      )}
      <LiveReadout text={`${label} ${balanceText(day.cents)}`} />
    </section>
  );
}
