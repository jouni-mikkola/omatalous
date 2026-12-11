// Decision: where the balance has been and where the coming pays and bills take it, one day at a time
import { type KeyboardEvent, type PointerEvent, useId } from "react";
import { useWidth } from "../../hooks.ts";
import { monthTick } from "../../format.ts";
import type { DashboardData } from "../../types.ts";
import { crisp } from "../draw.ts";
import { areaPath, linePath } from "../kit/path.ts";
import { nearestIndex, stepIndex } from "../kit/readout.ts";
import { linear, points } from "../kit/scale.ts";
import { moneyAxis } from "../kit/ticks.ts";
import { t } from "../../text.ts";
import "../../styles/charts.css";

export type TimelineDay = NonNullable<DashboardData["timeline"]>["days"][number];

/** Room right of the line for the values of the grid lines, above it for a pay's name and under it for the months. */
const RIGHT = 52;
const RIGHT_NARROW = 44;
const TOP = 30;
const BOTTOM = 26;
/** The width a first paint draws at, before the box is measured. */
const UNMEASURED = 640;
/** The low point's name stands left of its dot, right of it when the dot is closer than this to the left edge. The line comes from above on that side, so the name sits under it. On a narrow chart it stands under the dot, over it where there is no room under. */
const LOW_NAME_ROOM = 130;

/**
 * The balance as a line a day over `days` (oldest first): solid up to today, dotted on a tinted band after it, the pays as
 * lime dots and the bills as small dots, none named (the readout names them on the day under the pointer). Three or four faint grid lines carry their values at the right edge.
 * `at` is the day the readout shows (null: today); the pointer, touch and the arrow keys move it, Escape lets go.
 * `low` is the one marked day (the lowest ahead) with its `lowLabel`; `zero` draws the zero line of a balance that can be below it.
 */
export function TimelineChart({ days, today, at, onAt, label, low, lowLabel, zero }: { days: readonly TimelineDay[]; today: number; at: number | null; onAt: (i: number | null) => void; label: string; low: number | null; lowLabel: string; zero: boolean }) {
  const [ref, measured] = useWidth<HTMLDivElement>();
  const gradient = useId().replace(/:/g, "");
  const width = measured || UNMEASURED;
  const narrow = width < 520;
  const right = narrow ? RIGHT_NARROW : RIGHT;
  const height = Math.max(250, Math.min(440, Math.round(width * (narrow ? 0.72 : 0.3))));
  const plotW = Math.max(1, width - right);
  const plotH = height - TOP - BOTTOM;
  const cents = days.map((d) => d.cents);
  const y = linear([...cents, ...days.flatMap((d) => d.rangeCents ?? [])], [plotH, 0], { zero: false, target: 3 });
  const x = points(days.length, plotW);
  const floor = y.domain[0];
  const pastKeep = days.map((_, i) => i).filter((i) => i <= today);
  const aheadKeep = days.map((_, i) => i).filter((i) => i >= today);
  const xs = days.map((_, i) => x(i));
  const marks = days.flatMap((d, i) => (d.pay || d.bill ? [{ i, pay: d.pay }] : []));
  const monthStarts = days.flatMap((d, i) => (d.date.endsWith("-01") && i > 0 ? [{ i, text: monthTick(Number(d.date.slice(5, 7))) }] : []));
  const shown = at ?? today;

  const move = (e: PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    onAt(nearestIndex(xs, e.clientX - box.left));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const next = stepIndex(e.key, at ?? today, days.length);
    if (next === undefined) return;
    e.preventDefault();
    onAt(next === today ? null : next);
  };

  return (
    <div className="chart timeline-chart" ref={ref}>
      <svg width={width} height={height} role="group" aria-label={label} tabIndex={0} onKeyDown={onKey} onBlur={() => onAt(null)}>
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" className="tl-stop-hi" />
            <stop offset="1" className="tl-stop-lo" />
          </linearGradient>
        </defs>
        <g transform={`translate(0,${TOP})`}>
          <rect className="tl-band" x={x(today)} y={0} width={plotW - x(today)} height={plotH} />
          {y.ticks.map((tick) => (
            <g key={tick} transform={`translate(0,${crisp(y(tick))})`}>
              <line className="tl-grid" x1={0} x2={plotW} />
              <text className="tl-tick" x={plotW + 8} dy="0.32em">
                {moneyAxis(tick)}
              </text>
            </g>
          ))}
          {zero && y.domain[0] < 0 && y.domain[1] > 0 && <line className="tl-zero" x1={0} x2={plotW} y1={crisp(y(0))} y2={crisp(y(0))} />}
          <path className="tl-area" d={areaPath(days.map(() => floor), cents.map((c, i) => (i <= today ? c : null)), x, y)} fill={`url(#${gradient})`} />
          {/* after today the balance is a range: the line is its middle, the band its two ends of everyday spending */}
          <path className="tl-range" d={areaPath(days.map((d) => d.rangeCents?.[0] ?? null), days.map((d) => d.rangeCents?.[1] ?? null), x, y)} />
          {/* the two paths stay the same elements over a change of the span or the view, so the line is wiped in once, when its data first shows, and is then redrawn in place */}
          <path className="tl-line draw" d={linePath(cents, x, y, pastKeep)} />
          <path className="tl-line tl-ahead draw" d={linePath(cents, x, y, aheadKeep)} />
          {/* a line that ends on the newest row, before today, has no day ahead to divide from */}
          {today < days.length - 1 && (
            <>
              <line className="tl-today" x1={crisp(x(today))} x2={crisp(x(today))} y1={-TOP + 14} y2={plotH} />
              <text className="tl-name" x={x(today)} y={-TOP + 10} textAnchor="middle">
                {t("home.tl_today")}
              </text>
            </>
          )}
          {marks.map(({ i, pay }) => (
            <circle key={i} className={pay ? "tl-mark tl-pay" : "tl-mark tl-bill"} cx={x(i)} cy={y(cents[i]!)} r={pay ? 4.5 : 3.5} />
          ))}
          {low !== null && (
            <g>
              {days[low]!.rangeCents && <line className="tl-low-range" x1={crisp(x(low))} x2={crisp(x(low))} y1={y(days[low]!.rangeCents![0])} y2={y(days[low]!.rangeCents![1])} />}
              <circle className="tl-low" cx={x(low)} cy={y(cents[low]!)} r={6} />
              <text className="tl-name tl-low-name" x={x(low) + (narrow ? 6 : x(low) < LOW_NAME_ROOM ? 12 : -12)} dy="0.32em" y={y(cents[low]!) + (narrow ? (plotH - y(cents[low]!) > 30 ? 20 : -16) : 0)} textAnchor={!narrow && x(low) < LOW_NAME_ROOM ? "start" : "end"}>
                {lowLabel}
              </text>
            </g>
          )}
          <line className="tl-axis" x1={0} x2={plotW} y1={crisp(plotH)} y2={crisp(plotH)} />
          {monthStarts.map((m) => (
            <text key={m.i} className="tl-name tl-month" x={x(m.i)} y={plotH + 18} textAnchor="middle">
              {m.text}
            </text>
          ))}
          {days.length > 0 && (
            <g className="tl-pick" aria-hidden="true">
              {at !== null && <line className="tl-rule" x1={crisp(x(shown))} x2={crisp(x(shown))} y1={0} y2={plotH} />}
              <circle className="tl-halo" cx={x(shown)} cy={y(cents[shown]!)} r={11} />
              <circle className="tl-dot" cx={x(shown)} cy={y(cents[shown]!)} r={5} />
            </g>
          )}
          <rect className="tl-hit" x={0} y={-TOP} width={plotW} height={height} onPointerMove={move} onPointerDown={move} onPointerLeave={(e) => e.pointerType === "mouse" && onAt(null)} />
        </g>
      </svg>
    </div>
  );
}
