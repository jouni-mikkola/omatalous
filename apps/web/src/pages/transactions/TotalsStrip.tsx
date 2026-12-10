/**
 * What the filtered rows add up to, above the list. The page's one picture: the bars of the period by day, week or month in
 * a dark panel, with a fixed readout over them (the sum of the bar the pointer, a touch or the keys are on, the period's
 * own at rest, and that bar's biggest rows). Under it the sums as figures, each with its change against the period before
 * (`against`). Decision: is this filter's money what the household expected, and when did it move.
 * Every figure, the changes of the chips too, is a server field (`/api/transactions`); the web only draws them.
 */
import { useEffect, useRef, useState } from "react";
import { DeltaChip } from "../../components/DeltaChip.tsx";
import { Figure } from "../../components/Figure.tsx";
import { HeroFigure } from "../../components/HeroFigure.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { dateRange, dayHeading, money, monthLong, rowMoney } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { CalendarDay } from "@banking/core";
import { YearCalendar } from "../../charts/YearCalendarLazy.tsx";
import { Cumulative, type CumulativeLines, sumReadout } from "./Cumulative.tsx";
import { binEnd, binName, Histogram, type MoneyBin, type Unit, unitTitle } from "./Histogram.tsx";
import type { Period } from "./DateRange.tsx";
import "../../styles/home.css";

export interface Totals {
  total: number;
  /** Null while the server's figures are older than the rows: the strip then says it is updating instead of a sum. */
  inCents: number | null;
  outCents: number | null;
  netCents?: number | null;
  /** What the rows move onto savings or into savings categories, negative when taken out: Tulos is `netCents` less this. */
  savedCents?: number | null;
  /** Tulos of the rows (`totalsOf`): `netCents` less what moved to savings, with the credit the rows draw. */
  leftCents?: number | null;
  /** The change of each sum from the period before to this one; null without a period before or while either answer is older than the rows. */
  against?: { inCents: number; outCents: number; netCents: number | null; leftCents: number | null } | null;
  span?: Period | null;
  histogram?: { unit: Unit; bins: MoneyBin[] } | null;
  /** The running money out of a period that is one month from its first day, set against two other months; absent for any other period. */
  cumulative?: CumulativeLines | null;
  /** For a period of over three months and up to a year: the days that spent money with their tint, which the calendar draws in the bars' place. */
  calendar?: CalendarDay[];
}

type Series = "out" | "in";
type View = "days" | "sum";

/** The part of a listed row the readout names: what the page of the list has of the bar's days. */
export interface ReadoutRow {
  bookingDate: string;
  merchant: string;
  amountCents: number;
  isTransfer?: boolean;
}

/** The rows the readout names under a bar: the biggest of the chosen direction, the rest as a count. */
const ROWS_SHOWN = 3;

const signedFigure = (cents: number): string => `${cents > 0 ? "+" : ""}${money(cents, false)}`;

/** `income`: the limit is income only, so the histogram starts on money in. */
export function TotalsStrip({ totals, income, today, onPick, rows = [] }: { totals: Totals; income: boolean; today: string; onPick: (p: Period) => void; rows?: ReadoutRow[] }) {
  const span = totals.span;
  const hist = totals.histogram;
  const [series, setSeries] = useState<Series>(income ? "in" : "out");
  const [seenIncome, setSeenIncome] = useState(income);
  const [at, setAt] = useState<number | null>(null);
  const [view, setView] = useState<View>("days");
  const [dayAt, setDayAt] = useState<string | null>(null);
  if (seenIncome !== income) {
    setSeenIncome(income);
    setSeries(income ? "in" : "out");
  }
  // the period before the last pick from the histogram, for Escape (one step back in the history, where the pick is the top entry); it holds only while that pick is the period on show
  const [back, setBack] = useState<Period | null>(null);
  // the address once the pick is on show: Escape steps back only while it is still the address, else a later filter change would be undone
  const pickedHash = useRef<string | null>(null);
  const pickShown = back !== null && span != null && back.from === span.from && back.to === span.to;
  useEffect(() => {
    if (!pickShown) pickedHash.current = null;
    else if (pickedHash.current === null) pickedHash.current = window.location.hash;
  }, [pickShown]);
  const pickPeriod = (p: Period) => {
    if (span) setBack(p);
    pickedHash.current = null;
    onPick(p);
  };
  const inSeries = series === "in";
  const histTitle = t(inSeries ? "tx.hist_in" : "tx.hist_out", { unit: hist ? unitTitle(hist.unit) : "" });
  // Käteen jäi says nearly what Erotus says, so it takes Erotus's place when it differs from it
  const shownResult = totals.leftCents !== undefined && totals.leftCents !== null && totals.leftCents !== totals.netCents;
  const known = totals.inCents !== null && totals.outCents !== null;
  const before = totals.against ?? null;
  const chip = (cents: number | null, goodWhen: "up" | "down") => cents !== null && <DeltaChip cents={cents} goodWhen={goodWhen} />;
  // the first figure leads; each of the rest is a name, its sum and its change. Spending is told as the size of what went out, like its change chip and the bars of the picture
  const figures: { name: string; text: string; delta: number | null; goodWhen: "up" | "down"; income?: boolean }[] = known
    ? [
        income
          ? { name: t("tx.income"), text: signedFigure(totals.inCents!), delta: before?.inCents ?? null, goodWhen: "up", income: true }
          : { name: t("tx.spending"), text: money(totals.outCents!, false), delta: before?.outCents ?? null, goodWhen: "down" },
        income
          ? { name: t("tx.spending"), text: money(totals.outCents!, false), delta: before?.outCents ?? null, goodWhen: "down" }
          : { name: t("tx.income"), text: signedFigure(totals.inCents!), delta: before?.inCents ?? null, goodWhen: "up", income: true },
        ...(totals.netCents != null && !shownResult ? [{ name: t("tx.difference"), text: signedFigure(totals.netCents), delta: before?.netCents ?? null, goodWhen: "up" as const }] : []),
        ...(totals.savedCents != null && totals.savedCents !== 0 ? [{ name: t(totals.savedCents > 0 ? "tx.saved" : "tx.savings_drawn"), text: money(Math.abs(totals.savedCents), false), delta: null, goodWhen: "up" as const }] : []),
        ...(shownResult && totals.leftCents != null ? [{ name: t("tx.result"), text: signedFigure(totals.leftCents), delta: before?.leftCents ?? null, goodWhen: "up" as const }] : []),
      ]
    : [];
  // the running total is of spending only, and only for a period that is one month from its first day
  const lines = !inSeries && totals.cumulative?.now ? totals.cumulative : null;
  const sum = lines && view === "sum" ? sumReadout(lines, at) : null;
  const calendar = !inSeries && !sum && span && totals.calendar ? totals.calendar : null;
  const dayShown = calendar && dayAt ? calendar.find((d) => d.date === dayAt) : undefined;
  const bars = hist && hist.bins.length > 1 ? hist.bins : null;
  const bar = bars && at !== null && at < bars.length ? bars[at]! : null;
  const seriesName = t(inSeries ? "tx.income" : "tx.spending");
  const barCents = sum ? sum.cents : dayShown ? dayShown.cents : bar ? (inSeries ? bar.inCents : bar.outCents) : inSeries ? totals.inCents : totals.outCents;
  const labelOf = sum ? sum.day : dayShown ? dayHeading(dayShown.date, today) : bar && hist ? binName(bar, hist.unit, today) : span ? dateRange(span.from, span.to) : "";
  // the bar's own rows that the page of the list has, the biggest first; the rest is told as a count
  const inBar = bar && hist ? rows.filter((r) => !r.isTransfer && r.bookingDate >= bar.start && r.bookingDate <= binEnd(bar.start, hist.unit) && (inSeries ? r.amountCents > 0 : r.amountCents < 0)).sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents)) : [];
  const named = sum ? [] : inBar.slice(0, ROWS_SHOWN);
  const restCount = !sum && bar ? (inSeries ? bar.inCount : bar.outCount) - named.length : 0;
  return (
    <section className="tx-totals" aria-label={t("tx.totals_label")}>
      {bars && hist && known && (
        <figure className="panel panel-ink timeline tx-hist">
          <figcaption className="tl-head">
            <span className="sr-only">{histTitle}</span>
            <p className="tl-label">{seriesName} <span className="tx-totals-span">{labelOf}</span></p>
            <Segmented<Series>
              label={t("tx.series")}
              value={series}
              options={[
                { value: "out", label: t("tx.spending") },
                { value: "in", label: t("tx.income") },
              ]}
              onChange={(next) => {
                setAt(null);
                setSeries(next);
              }}
            />
            {lines && (
              <Segmented<View>
                label={t("tx.view")}
                value={view}
                options={[
                  { value: "days", label: t("tx.view_days") },
                  { value: "sum", label: t("tx.view_sum") },
                ]}
                onChange={(next) => {
                  setAt(null);
                  setView(next);
                }}
              />
            )}
          </figcaption>
          <div className="tl-readout">
            <div className="tl-balance">
              <HeroFigure text={money(barCents ?? 0, false)} />
              <p className="tl-label tx-totals-count">{sum || dayShown ? labelOf : tn(bar ? (inSeries ? bar.inCount : bar.outCount) : totals.total, "tx.event_one", "tx.event_many")}</p>
            </div>
            <ul className="tl-rows">
              {named.map((r, i) => (
                <li key={`${i}:${r.merchant}`} className={r.amountCents > 0 ? "is-in" : undefined}>
                  <span>{r.merchant}</span>
                  <b className="num">{rowMoney(r.amountCents)}</b>
                </li>
              ))}
              {sum?.against.map((a) => (
                <li key={a.month}>
                  <span>{t("tx.sum_same", { month: monthLong(a.month) })}</span>
                  <b className="num">{money(a.cents)}</b>
                </li>
              ))}
              {named.length > 0 && restCount > 0 && (
                <li>
                  <span>{tn(restCount, "home.tl_more_one", "home.tl_more_many")}</span>
                </li>
              )}
            </ul>
          </div>
          {sum && lines ? <Cumulative lines={lines} index={at} onIndex={setAt} /> : calendar && span ? <YearCalendar from={span.from} to={span.to} days={calendar} today={today} name={t("tx.hist_out", { unit: unitTitle("day") })} onPick={(d) => pickPeriod({ from: d, to: d })} onAt={setDayAt} /> : <Histogram key={series} unit={hist.unit} bins={hist.bins} income={inSeries} today={today} last={span?.to ?? today} onAt={setAt} onPick={pickPeriod} restore={pickShown ? () => { if (window.location.hash === pickedHash.current) window.history.back(); } : null} />}
        </figure>
      )}
      <div className="tx-sums">
        {!known && <p className="tx-totals-meta">{t("tx.updating")}</p>}
        {known && (
          <dl className="numbers tx-totals-kv">
            {figures.map((f) => (
              <div key={f.name}>
                <dd className={f.income ? "tx-in" : undefined}>
                  <Figure text={f.text} size="l" />
                  {chip(f.delta, f.goodWhen)}
                </dd>
                <dt>{f.name}</dt>
              </div>
            ))}
          </dl>
        )}
      </div>
    </section>
  );
}

/** The strip before the first answer: its own frame at its final size, grey bars where the figures and the bars will stand. */
export function StripSkeleton() {
  return (
    <section className="tx-totals tx-skel" aria-hidden="true">
      <div className="panel panel-ink tx-skel-panel" />
      <div className="tx-sums">
        <span className="tx-skel-figs">
          <span className="sk-bar sk-fig" />
        </span>
      </div>
    </section>
  );
}
