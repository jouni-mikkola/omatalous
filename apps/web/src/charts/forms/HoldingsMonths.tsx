// Decision: is the money on the accounts growing against what is owed on the cards, and in which month did it turn
import { css } from "../../css.ts";
import { useTween } from "../kit/tween.ts";
import "../../styles/report-balances.css";

export interface HoldingsMonth {
  month: string;
  /** The short name under the column. */
  tick: string;
  /** What a screen reader hears for the column. */
  name: string;
  /** The money on the accounts as written over the lit column; null when it is not known. */
  value: string | null;
  /** What the accounts held at the end of the month; null when it is not known. */
  cash: number | null;
  /** What was owed on the cards; null when it is not known. */
  debt: number | null;
}

/** The side of the axis a click on a column's bar picks: the money held above it, the card debt below it. */
export type HoldingSide = "cash" | "debt";

/**
 * The months as columns on one axis: the money on the accounts above it and the debt on the cards below it, on one scale. The picked
 * month is lit and the rest are lighter; the pointer over another column previews it (`onHover`), a click picks it (`onPick`) and a
 * click on a bar also picks its side (`onSide`). The bars glide when the months change. The readout of the month stands outside,
 * above the chart.
 */
export function HoldingsMonths({ months, picked, hovered, side, onHover, onPick, onSide, label }: {
  months: readonly HoldingsMonth[];
  picked: number;
  hovered: number | null;
  side: HoldingSide | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onSide: (side: HoldingSide) => void;
  label: string;
}) {
  const n = months.length;
  const values = useTween([...months.map((m) => Math.max(0, m.cash ?? 0)), ...months.map((m) => Math.max(0, m.debt ?? 0))]);
  const up = Math.max(0, ...values.slice(0, n));
  const down = Math.max(0, ...values.slice(n));
  // one scale for both sides; the room under the axis is there only while some month owes something
  const reach = Math.max(1, up + down) * 1.06;
  const lit = hovered ?? picked;
  return (
    <div className="hm" role="group" aria-label={label}>
      <div className="hm-plot" onPointerLeave={(e) => e.pointerType === "mouse" && onHover(null)}>
        <div className="hm-cols">
          {months.map((m, i) => (
            <button
              key={m.month}
              type="button"
              className="hm-col"
              data-lit={i === lit ? "" : undefined}
              aria-pressed={i === picked}
              aria-label={m.name}
              onPointerEnter={(e) => e.pointerType === "mouse" && onHover(i)}
              onFocus={() => onHover(i)}
              onBlur={() => onHover(null)}
              onClick={(e) => {
                onPick(i);
                const bar = (e.target as HTMLElement).dataset.side;
                if (bar === "cash" || bar === "debt") onSide(bar);
              }}
            >
              <span className="hm-up" ref={css({ "flex-basis": `${(up / reach) * 100}%` })}>
                <i className="hm-bar" data-side="cash" data-off={side === "debt" ? "" : undefined} ref={css({ height: `${(values[i]! / Math.max(up, 1)) * 100}%` })} />
                {i === lit && m.value !== null && (
                  <b className="hm-value" aria-hidden="true" ref={css({ bottom: `${(values[i]! / Math.max(up, 1)) * 100}%` })}>
                    {m.value}
                  </b>
                )}
              </span>
              <span className="hm-down" ref={css({ "flex-basis": `${(down / reach) * 100}%` })}>
                <i className="hm-bar" data-side="debt" data-off={side === "cash" ? "" : undefined} ref={css({ height: `${(values[n + i]! / Math.max(down, 1)) * 100}%` })} />
              </span>
            </button>
          ))}
        </div>
        <span className="hm-axis" aria-hidden="true" ref={css({ top: `${(up / reach) * 100}%` })} />
      </div>
      <div className="hm-ticks" aria-hidden="true">
        {months.map((m, i) => (
          <span key={m.month} data-lit={i === lit ? "" : undefined}>
            <span className="hm-tick-full">{m.tick}</span>
            <span className="hm-tick-first">{Number(m.month.slice(5, 7))}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
