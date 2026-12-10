// Decision: which of the next twelve months carries the heavy bills, so the quarterly and yearly ones are seen before their month comes
import { answerMoney, monthLabel } from "../format.ts";
import { css } from "../css.ts";
import { t } from "../text.ts";
import "../styles/bill-grid.css";

/** A month's bar: `totalCents` the month's bills, `estimateCents` the part of them whose sum is a guess, drawn lighter at the top of the bar. */
export interface MonthBar {
  month: string;
  totalCents: number;
  estimateCents: number;
}

/** Twelve bars, one a month, each as tall as the month's bills against the heaviest month; a tap picks the month. */
export function MonthBars({ bars, picked, onPick }: { bars: readonly MonthBar[]; picked: string; onPick: (month: string) => void }) {
  const reach = Math.max(1, ...bars.map((b) => b.totalCents));
  return (
    <div className="mb-bars" role="group" aria-label={t("bills.months_label")}>
      {bars.map((b) => (
        <button key={b.month} type="button" className="mb-bar" aria-pressed={b.month === picked} aria-label={`${monthLabel(b.month)} ${answerMoney(b.totalCents)}`} onClick={() => onPick(b.month)}>
          <span className="mb-plot" aria-hidden="true">
            <i className="mb-whole" ref={css({ height: `${(b.totalCents / reach) * 100}%`, "--estimate": b.totalCents > 0 ? `${(b.estimateCents / b.totalCents) * 100}%` : "0%" })}>
              <i className="mb-estimate" />
            </i>
          </span>
          <span className="mb-label">{monthLabel(b.month)}</span>
        </button>
      ))}
    </div>
  );
}
