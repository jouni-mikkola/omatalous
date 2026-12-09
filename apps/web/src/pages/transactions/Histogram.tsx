/**
 * The bars of the strip: money out or in by day, week or month, as the server bins the filter's rows. A tap on a bar
 * limits the period to that day, week or month. Dragging across bars, or Shift with the arrow keys and Enter, limits it to
 * the span; Escape returns to the period before (ADR 0023).
 */
import { addDays } from "@banking/core";
import { useState } from "react";
import { css } from "../../css.ts";
import { date, dateRange, dayHeading, money, monthLong } from "../../format.ts";
import { indexAtX, useSpan } from "../../charts/kit/span.ts";
import { t, tn } from "../../text.ts";
import type { Period } from "./DateRange.tsx";

export interface MoneyBin {
  start: string;
  count: number;
  outCount: number;
  inCount: number;
  inCents: number;
  outCents: number;
}

export type Unit = "day" | "week" | "month";

const binEnd = (start: string, unit: Unit): string => {
  if (unit === "day") return start;
  if (unit === "week") return addDays(start, 6);
  const [y, m] = [Number(start.slice(0, 4)), Number(start.slice(5, 7))];
  return addDays(m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`, -1);
};

const binName = (b: MoneyBin, unit: Unit, today: string): string =>
  unit === "day" ? dayHeading(b.start, today) : unit === "week" ? t("tx.week", { range: dateRange(b.start, binEnd(b.start, unit)) }) : monthLong(b.start.slice(0, 7));

export const unitTitle = (unit: Unit): string => t(`tx.unit_${unit}`);

/**
 * Where the peak's sum is tied to an edge of the plot instead of its bar: centred on a bar near an edge it would stick
 * out. The share is a rule of thumb for a sum of about 70 px over a plot of a phone's width.
 */
export function peakEdge(peak: number, bins: number): "start" | "end" | undefined {
  const at = (peak + 0.5) / bins;
  return at < 0.15 ? "start" : at > 0.85 ? "end" : undefined;
}

export function Histogram({ unit, bins, today, last, income, onPick, restore }: { unit: Unit; bins: MoneyBin[]; today: string; last: string; income: boolean; onPick: (p: Period) => void; restore: (() => void) | null }) {
  const [at, setAt] = useState<number | null>(null);
  const [focused, setFocused] = useState(false);
  const spanOf = (lo: number, hi: number): Period => ({ from: bins[lo]!.start, to: binEnd(bins[hi]!.start, unit) });
  const drag = useSpan({
    n: bins.length,
    indexOf: (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      return indexAtX(e.clientX, r.left, r.width, bins.length);
    },
    onSpan: (lo, hi) => onPick(spanOf(lo, hi)),
    onRelease: restore ?? undefined,
    taken: restore !== null,
  });
  const value = (b: MoneyBin) => (income ? b.inCents : b.outCents);
  const max = Math.max(0, ...bins.map(value));
  const peak = bins.findIndex((b) => value(b) === max && max > 0);
  const n = bins.length;
  const edge = peakEdge(peak, n);
  const W = 100;
  const H = 40;
  const gap = n > 60 ? 0.15 : 0.3;
  const shown = at ?? peak;
  const b = shown >= 0 ? bins[shown] : undefined;
  // at rest the peak's sum above its bar says the picture; the line under it is of the bar the pointer or the keyboard is on
  const readout = drag.bounds ? t("tx.span_readout", { range: dateRange(spanOf(...drag.bounds).from, spanOf(...drag.bounds).to) }) : b && (at !== null || focused) ? t(income ? "tx.readout_in" : "tx.readout_out", { bin: binName(b, unit, today), amount: money(value(b)), events: tn(income ? b.inCount : b.outCount, "tx.event_one", "tx.event_many") }) : "";
  const histTitle = t(income ? "tx.hist_in" : "tx.hist_out", { unit: unitTitle(unit) });
  return (
    <>
      <div className="tx-hist-plot">
        {peak >= 0 && (
          <span className="tx-hist-peak" data-edge={edge} ref={css({ left: edge ? undefined : `${((peak + 0.5) / n) * 100}%` })} aria-hidden="true">
            {money(max)}
          </span>
        )}
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t("tx.hist_aria", { title: histTitle, max: money(max) })}
          tabIndex={0}
          aria-description={t("tx.span_keys")}
          onPointerDown={drag.handlers.onPointerDown}
          onPointerUp={drag.handlers.onPointerUp}
          onPointerCancel={drag.handlers.onPointerCancel}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setAt(indexAtX(e.clientX, r.left, r.width, n));
            drag.handlers.onPointerMove(e);
          }}
          onPointerLeave={() => setAt(null)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (drag.keys(e, at ?? Math.max(0, peak), setAt)) return;
            if (e.key === "ArrowRight") setAt(Math.min(n - 1, (at ?? peak) + 1));
            else if (e.key === "ArrowLeft") setAt(Math.max(0, (at ?? peak) - 1));
            else if (e.key === "Enter" && b) onPick({ from: b.start, to: binEnd(b.start, unit) });
          }}
        >
          <line className="tx-hist-base" x1={0} x2={W} y1={H - 0.5} y2={H - 0.5} vectorEffect="non-scaling-stroke" />
          {drag.bounds && <rect className="tx-hist-span" x={(drag.bounds[0] * W) / n} width={((drag.bounds[1] - drag.bounds[0] + 1) * W) / n} y={0} height={H} />}
          {bins.map((x, i) => {
            const h = max ? (value(x) / max) * (H - 4) : 0;
            const w = W / n;
            return <g key={x.start}>{h > 0 && <rect className={`tx-hist-bar${i === shown ? " on" : ""}${income ? " in" : ""}`} x={i * w + (w * gap) / 2} width={w * (1 - gap)} y={H - 1 - h} height={h} />}</g>;
          })}
        </svg>
      </div>
      <div className="tx-hist-axis" aria-hidden="true">
        <span>{bins[0] ? date(bins[0].start) : ""}</span>
        <span>{date(last)}</span>
      </div>
      <p className="tx-hist-readout" aria-live="polite">
        {readout}
      </p>
    </>
  );
}
