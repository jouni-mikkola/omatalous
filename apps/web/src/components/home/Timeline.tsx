// Decision: is the balance enough for what is coming, and what moved it on any day
import { useState } from "react";
import { TimelineChart } from "../../charts/forms/TimelineChart.tsx";
import { LiveReadout } from "../../charts/kit/Readout.tsx";
import { dayHeading, rowMoney, answerMoney } from "../../format.ts";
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
 * pointer, a touch or the arrow keys otherwise. The switch picks how far back the line starts.
 */
export function Timeline({ timeline, today, stamp }: { timeline: NonNullable<DashboardData["timeline"]>; today: string; stamp: string | null }) {
  const [span, setSpan] = useState<Span>("2");
  const [at, setAt] = useState<number | null>(null);
  const all = timeline.days;
  const first = Math.max(0, all.findIndex((d) => d.date === today) - SPAN_DAYS[span]);
  const days = all.slice(first);
  const todayAt = days.findIndex((d) => d.date === today);
  const picked = at !== null && at < days.length ? at : null;
  const day = days[picked ?? todayAt]!;
  const key = day.date === today ? "home.tl_label_today" : day.forecast ? "home.tl_label_future" : "home.tl_label_past";
  const label = t(key, { date: dayHeading(day.date, today) });
  return (
    <section className="panel panel-ink timeline" aria-label={t("nav.overview")}>
      <header className="tl-head">
        <div>
          <h2 className="finding">{t("nav.overview")}</h2>
          {stamp && <p className="sync-stamp">{stamp}</p>}
        </div>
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
      </header>
      <div className="tl-readout">
        <div className="tl-balance">
          <p className="kicker tl-label">{label}</p>
          <HeroFigure text={answerMoney(day.cents)} bad={day.cents < 0} />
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
      <TimelineChart days={days} today={todayAt} at={picked} onAt={setAt} label={t("home.tl_chart")} />
      <LiveReadout text={`${label} ${answerMoney(day.cents)}`} />
    </section>
  );
}
