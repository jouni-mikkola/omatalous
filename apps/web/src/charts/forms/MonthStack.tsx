// Decision: what each month's money went to and how it compares with what came in, one month picked for the list under it
import { css } from "../../css.ts";
import { moneyTick } from "../../format.ts";
import { t } from "../../text.ts";
import { barTicks } from "../scale.ts";
import { useTween } from "../kit/tween.ts";
import "../../styles/report-months.css";

export interface StackMonth {
  month: string;
  /** The short name under the column. */
  tick: string;
  /** What a screen reader hears for the column. */
  name: string;
  /** The month does not stand for a whole month (running, or only partly in the data): drawn lighter. */
  partial: boolean;
  /** Spending per part, in the order of `parts`. */
  cents: readonly number[];
  /** The income line's point; null when the month has no income figure. */
  income: number | null;
  /** The same month a year earlier, drawn as a hollow outline behind the column; absent where that month is not in the data. */
  previous?: number | null;
}

/** One part of the stack: its colour (the series of tokens.css, 1 to 6; null the grey of the rest) and name. */
export interface StackPart {
  key: string;
  tint: number | null;
  label: string;
}

/**
 * The months as columns of spending stacked by part, each part the same colour in every column, and the income as a line over
 * them. The picked month is lit and the rest are lighter; the pointer over another column previews it (`onHover`), a click picks
 * it (`onPick`) and a click on a part also picks the part (`onPart`). The values glide when the mode changes. The readout of the
 * month stands outside, above the chart.
 */
export function MonthStack({ months, parts, picked, hovered, part, onHover, onPick, onPart, label }: {
  months: readonly StackMonth[];
  parts: readonly StackPart[];
  picked: number;
  hovered: number | null;
  part: string | null;
  onHover: (i: number | null) => void;
  onPick: (i: number) => void;
  onPart: (key: string) => void;
  label: string;
}) {
  const shownCents = useTween(months.flatMap((m) => m.cents));
  const incomes = useTween(months.map((m) => m.income ?? 0));
  const top = Math.max(1, ...months.map((m) => Math.max(m.cents.reduce((s, v) => s + v, 0), m.income ?? 0, m.previous ?? 0))) * 1.08;
  const reach = useTween([top])[0]!;
  const lit = hovered ?? picked;
  // faint lines with their value in the gutter at the right, so the height of a column and of the income line has a scale
  const grid = barTicks(top, 3).ticks.filter((v) => v > 0 && v < reach);
  const n = months.length;
  const known = months.flatMap((m, i) => (m.income === null ? [] : [i]));
  const line = known.map((i, k) => `${k === 0 || known[k - 1] !== i - 1 ? "M" : "L"}${i + 0.5} ${100 - (incomes[i]! / reach) * 100}`).join("");
  return (
    <div className="stk" role="group" aria-label={label}>
      <div className="stk-plot" onPointerLeave={(e) => e.pointerType === "mouse" && onHover(null)}>
        <div className="stk-grid" aria-hidden="true">
          {grid.map((v) => (
            <span key={v} ref={css({ bottom: `${(v / reach) * 100}%` })}>
              <em>{moneyTick(v)}</em>
            </span>
          ))}
        </div>
        <div className="stk-cols">
          {months.map((m, i) => {
            const own = parts.map((_, k) => shownCents[i * parts.length + k]!);
            const total = own.reduce((s, v) => s + v, 0);
            return (
              <button
                key={m.month}
                type="button"
                className="stk-col"
                data-lit={i === lit ? "" : undefined}
                data-picked={i === picked ? "" : undefined}
                data-partial={m.partial ? "" : undefined}
                aria-pressed={i === picked}
                aria-label={m.name}
                onPointerEnter={(e) => e.pointerType === "mouse" && onHover(i)}
                onFocus={() => onHover(i)}
                onBlur={() => onHover(null)}
                onClick={(e) => {
                  onPick(i);
                  const key = (e.target as HTMLElement).dataset.part;
                  if (key) onPart(key);
                }}
              >
                {m.previous != null && m.previous > 0 && <span className="stk-ghost" aria-hidden="true" ref={css({ height: `${(m.previous / reach) * 100}%` })} />}
                <span className="stk-bar" ref={css({ height: `${(total / reach) * 100}%` })}>
                  {parts.map((p, k) => (
                    <i key={p.key} className="stk-seg" data-tint={p.tint ?? undefined} data-part={p.key} data-off={part !== null && part !== p.key ? "" : undefined} ref={css({ "flex-grow": own[k]! })} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <svg className="stk-line" viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" aria-hidden="true">
          <path className="stk-halo" d={line} />
          <path className="stk-income" d={line} />
        </svg>
        {known.map((i) => (
          <span key={months[i]!.month} className="stk-dot" data-lit={i === lit ? "" : undefined} aria-hidden="true" ref={css({ left: `${((i + 0.5) / n) * 100}%`, bottom: `${(incomes[i]! / reach) * 100}%` })} />
        ))}
      </div>
      <div className="stk-ticks" aria-hidden="true">
        {months.map((m, i) => (
          <span key={m.month} data-lit={i === lit ? "" : undefined}>
            <span className="stk-tick-full">{m.tick}</span>
            <span className="stk-tick-first">{m.tick.charAt(0).toLocaleUpperCase()}</span>
          </span>
        ))}
      </div>
      {(known.length > 0 || months.some((m) => m.partial)) && (
        <div className="stk-key" aria-hidden="true">
          {known.length > 0 && (
            <>
              <i />
              {t("rpt.ms_income_key")}
            </>
          )}
          {months.some((m) => m.partial) && <span>{t("rpt.ms_partial_key")}</span>}
        </div>
      )}
    </div>
  );
}
