// Decision: is the balance enough for what is coming, and what moved it on any day
import { useState } from "react";
import { TimelineChart } from "../../charts/forms/TimelineChart.tsx";
import { LiveReadout } from "../../charts/kit/Readout.tsx";
import { dayHeading, dayMonth, rowMoney, answerMoney } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { HeroFigure } from "../HeroFigure.tsx";
import { Segmented } from "../ui/Segmented.tsx";

type Span = "1" | "2" | "3";
/** The days back each choice of the switch shows. */
const SPAN_DAYS: Record<Span, number> = { "1": 30, "2": 60, "3": 90 };

/**
 * Yhteenveto's page: the checking accounts' balance as one line from up to 90 days back to 30 ahead (`timeline`). The
 * readout above it is fixed: the figure and the day's own rows, today's when the pointer is away, the day under the
 * pointer, a touch or the arrow keys otherwise. The switch picks how far back the line starts. With `withCard` the line is the
 * balance less the cards' debt, from the first day every card's balance is known. The lowest day ahead is the one marked dot.
 */
export function Timeline({ timeline, today, stamp, withCard, onWithCard }: { timeline: NonNullable<DashboardData["timeline"]>; today: string; stamp: string | null; withCard: boolean; onWithCard: (on: boolean) => void }) {
  const [span, setSpan] = useState<Span>("2");
  const [at, setAt] = useState<number | null>(null);
  const all = timeline.days;
  // the last booked day: today, or the newest row's day when the data stops before it
  const end = all.filter((d) => !d.forecast).at(-1)!.date;
  const first = Math.max(0, all.findIndex((d) => d.date === end) - SPAN_DAYS[span]);
  const hasCard = all.find((d) => d.date === end)?.withCardCents != null;
  const shown = all.slice(first);
  const days = withCard && hasCard ? shown.flatMap((d) => (d.withCardCents === null ? [] : [{ ...d, cents: d.withCardCents, rangeCents: d.rangeCents && (d.rangeCents.map((c) => c + d.withCardCents! - d.cents) as [number, number]) }])) : shown;
  const low = withCard && hasCard ? timeline.cardLow : timeline.low;
  const lowAt = low ? days.findIndex((d) => d.date === low.date) : -1;
  const lowCents = low && (withCard && hasCard ? low.withCardCents : low.cents);
  const todayAt = days.findIndex((d) => d.date === end);
  const picked = at !== null && at < days.length ? at : null;
  const day = days[picked ?? todayAt]!;
  const key = day.date === today ? "home.tl_label_today" : day.forecast ? "home.tl_label_future" : "home.tl_label_past";
  const label = t(key, { date: dayHeading(day.date, today) });
  // after today a day is a range, so its figure says the two ends beside it
  const rangeText = (range: [number, number] | null) => (range && range[0] !== range[1] ? t("home.tl_range", { from: answerMoney(range[0]), to: answerMoney(range[1]) }) : null);
  const dayRange = day.forecast ? rangeText(day.rangeCents) : null;
  const lowRange = rangeText(days[lowAt]?.rangeCents ?? null);
  return (
    <section className="panel panel-ink timeline" aria-label={t("nav.overview")}>
      <header className="tl-head">
        <div>
          <h2 className="finding">{t("nav.overview")}</h2>
          {stamp && <p className="sync-stamp">{stamp}</p>}
        </div>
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
      </header>
      <div className="tl-readout">
        <div className="tl-balance">
          <p className="kicker tl-label">{label}</p>
          <HeroFigure text={answerMoney(day.cents)} bad={day.cents < 0} />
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
      <TimelineChart days={days} today={todayAt} at={picked} onAt={setAt} label={t("home.tl_chart")} low={lowAt >= 0 ? lowAt : null} lowLabel={low ? t("home.tl_low", { sum: lowRange ?? answerMoney(lowCents ?? low.cents), date: dayMonth(low.date) }) : ""} zero={withCard && hasCard} />
      <LiveReadout text={`${label} ${answerMoney(day.cents)}`} />
    </section>
  );
}
