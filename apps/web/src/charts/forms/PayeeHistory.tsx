// Decision: has this payee's price risen, and when did the household pay it
import { daysBetween } from "@banking/core";
import { css } from "../../css.ts";
import { date, moneyTick, monthLabel } from "../../format.ts";
import { t } from "../../text.ts";
import "../../styles/payee-history.css";

export interface PayeeMonth {
  month: string;
  cents: number;
  count: number;
}

export interface PayeePurchase {
  date: string;
  cents: number;
}

/**
 * One bar per month over the whole history of a payee. A pointer or the keyboard on a bar reads it out (`onAt`); the year
 * stands under each January and the first bar.
 */
export function PayeeMonths({ months, at, onAt }: { months: readonly PayeeMonth[]; at: number | null; onAt: (i: number | null) => void }) {
  const max = Math.max(1, ...months.map((m) => m.cents));
  return (
    <div className="ph" role="group" aria-label={t("tx.pp_months_chart")} onPointerLeave={(e) => e.pointerType === "mouse" && onAt(null)}>
      <div className="ph-plot">
        <span className="ph-top" aria-hidden="true">
          {moneyTick(max)}
        </span>
        {months.map((m, i) => (
          <button
            key={m.month}
            type="button"
            className="ph-col"
            data-lit={i === at ? "" : undefined}
            aria-label={`${monthLabel(m.month, true)}: ${moneyTick(m.cents)}`}
            onPointerEnter={(e) => e.pointerType === "mouse" && onAt(i)}
            onFocus={() => onAt(i)}
            onBlur={() => onAt(null)}
            onClick={() => onAt(i === at ? null : i)}
          >
            <span className="ph-bar" ref={css({ height: `${(Math.max(m.cents, 0) / max) * 100}%` })} />
          </button>
        ))}
      </div>
      <div className="ph-axis" aria-hidden="true">
        {months.map((m, i) => (
          <span key={m.month}>{i === 0 || m.month.endsWith("-01") ? m.month.slice(0, 4) : ""}</span>
        ))}
      </div>
    </div>
  );
}

/**
 * Every purchase as a dot: the day across, the sum up. A payee that is paid every month stands as a staircase, so a price
 * rise shows without a word. The arrow keys step from dot to dot.
 */
export function PayeeDots({ rows, at, onAt }: { rows: readonly PayeePurchase[]; at: number | null; onAt: (i: number | null) => void }) {
  const first = rows[0]!.date;
  const last = rows.at(-1)!.date;
  const span = Math.max(1, daysBetween(first, last));
  const max = Math.max(1, ...rows.map((r) => r.cents));
  const x = (date: string) => (daysBetween(first, date) / span) * 100;
  const nearest = (clientX: number, box: DOMRect) => {
    const day = ((clientX - box.left) / box.width) * span;
    let best = 0;
    for (let i = 1; i < rows.length; i++) if (Math.abs(daysBetween(first, rows[i]!.date) - day) < Math.abs(daysBetween(first, rows[best]!.date) - day)) best = i;
    return best;
  };
  return (
    <div className="ph" role="group" aria-label={t("tx.pp_purchases_chart")}>
      <div
        className="ph-plot ph-dots"
        tabIndex={0}
        onPointerMove={(e) => e.pointerType === "mouse" && onAt(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onPointerLeave={(e) => e.pointerType === "mouse" && onAt(null)}
        onClick={(e) => onAt(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
        onFocus={() => at === null && onAt(rows.length - 1)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") onAt(Math.min(rows.length - 1, (at ?? rows.length - 1) + 1));
          else if (e.key === "ArrowLeft") onAt(Math.max(0, (at ?? rows.length - 1) - 1));
          else if (e.key === "Escape") onAt(null);
        }}
      >
        <span className="ph-top" aria-hidden="true">
          {moneyTick(max)}
        </span>
        {rows.map((r, i) => (
          <i key={`${r.date}:${i}`} className="ph-dot" data-lit={i === at ? "" : undefined} aria-hidden="true" ref={css({ left: `${x(r.date)}%`, bottom: `${(Math.max(r.cents, 0) / max) * 100}%` })} />
        ))}
      </div>
      <div className="ph-axis ph-axis-ends" aria-hidden="true">
        <span>{date(first)}</span>
        <span>{date(last)}</span>
      </div>
    </div>
  );
}
