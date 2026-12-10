/**
 * The running total of the period's spending, day by day, over the same days of the month before and of the same month a
 * year before (a line only where that month has rows). Decision: is this month's spending ahead of or behind the months
 * it is set against, on the same day. Every figure is a server field (`cumulative` of `/api/transactions`).
 */
import { daysInMonth, monthEnd } from "@banking/core";
import { useState } from "react";
import { indexAtX } from "../../charts/kit/span.ts";
import { css } from "../../css.ts";
import { date, money, monthLong } from "../../format.ts";
import { t } from "../../text.ts";

interface Line {
  month: string;
  cents: number[];
}

export interface CumulativeLines {
  month: string;
  /** Null when the month has no row under the filter. */
  now: number[] | null;
  before: Line | null;
  yearAgo: Line | null;
}

const at = (cents: number[], day: number): number => cents[Math.min(day, cents.length) - 1] ?? 0;

/** What the strip says of day index `index` (null: the period's end): the day's running spend and the other months on the same day. */
export function sumReadout(lines: CumulativeLines, index: number | null): { day: string; cents: number; against: { month: string; cents: number }[] } {
  const now = lines.now ?? [];
  const day = Math.min(index ?? now.length - 1, now.length - 1) + 1;
  return {
    day: date(`${lines.month}-${String(day).padStart(2, "0")}`),
    cents: at(now, day),
    against: [lines.before, lines.yearAgo].flatMap((l) => (l ? [{ month: l.month, cents: at(l.cents, day) }] : [])),
  };
}

const W = 100;
const H = 40;
const LABEL_GAP = 9;

export function Cumulative({ lines, index, onIndex }: { lines: CumulativeLines; index: number | null; onIndex: (i: number | null) => void }) {
  const [focused, setFocused] = useState(false);
  const now = lines.now ?? [];
  const refs = [...(lines.before ? [{ ...lines.before, dashed: false }] : []), ...(lines.yearAgo ? [{ ...lines.yearAgo, dashed: true }] : [])];
  const n = Math.max(daysInMonth(lines.month), now.length, ...refs.map((l) => l.cents.length));
  const all = [0, ...now, ...refs.flatMap((l) => l.cents)];
  const hi = Math.max(...all);
  const lo = Math.min(...all);
  const x = (i: number) => ((i + 0.5) / n) * W;
  const y = (v: number) => H - 2 - ((v - lo) / (hi - lo || 1)) * (H - 6);
  const path = (cents: number[]) => cents.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join("");
  const last = now.length - 1;
  const move = (next: number) => onIndex(Math.max(0, Math.min(last, next)));
  const read = sumReadout(lines, index);
  const sr = focused || index !== null ? [t("tx.sum_readout", { day: read.day, amount: money(read.cents) }), ...read.against.map((a) => `${t("tx.sum_same", { month: monthLong(a.month) })} ${money(a.cents)}`)].join(", ") : "";
  // a name at the end of each of the other lines, nudged apart where two ends are close
  const names = refs
    .map((l) => ({ key: l.month, left: x(l.cents.length - 1), top: (y(l.cents[l.cents.length - 1]!) / H) * 100 - 6 }))
    .sort((a, b) => a.top - b.top);
  names.forEach((l, i) => {
    const prev = names[i - 1];
    if (prev && l.top - prev.top < LABEL_GAP) l.top = prev.top + LABEL_GAP;
  });
  return (
    <>
      <div className="tx-hist-plot tx-sum-plot">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t("tx.sum_aria", { amount: money(now[last] ?? 0) })}
          tabIndex={0}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            move(indexAtX(e.clientX, r.left, r.width, n));
          }}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            move(indexAtX(e.clientX, r.left, r.width, n));
          }}
          onPointerLeave={() => onIndex(null)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") move((index ?? last) + 1);
            else if (e.key === "ArrowLeft") move((index ?? last) - 1);
          }}
        >
          <line className="tx-hist-base" x1={0} x2={W} y1={y(0)} y2={y(0)} vectorEffect="non-scaling-stroke" />
          {refs.map((l) => (
            <path key={l.month} className={`tx-sum-ref${l.dashed ? " dashed" : ""}`} d={path(l.cents)} vectorEffect="non-scaling-stroke" />
          ))}
          {now.length > 0 && <path className="tx-sum-line" d={path(now)} vectorEffect="non-scaling-stroke" />}
          {index !== null && index <= last && <line className="tx-sum-cursor" x1={x(index)} x2={x(index)} y1={0} y2={H} vectorEffect="non-scaling-stroke" />}
        </svg>
        {names.map((l) => (
          <span key={l.key} className="tx-sum-name" ref={css({ right: `${100 - l.left}%`, top: `${l.top}%` })}>
            {monthLong(l.key)}
          </span>
        ))}
      </div>
      <div className="tx-hist-axis" aria-hidden="true">
        <span>{date(`${lines.month}-01`)}</span>
        <span>{date(monthEnd(lines.month))}</span>
      </div>
      <p className="tx-hist-readout sr-only" aria-live="polite">
        {sr}
      </p>
    </>
  );
}
