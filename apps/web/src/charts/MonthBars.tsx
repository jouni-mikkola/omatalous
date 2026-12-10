// Decision: which of the next twelve months carries the heavy bills, so the quarterly and yearly ones are seen before their month comes
import { answerMoney, monthLabel, monthLong } from "../format.ts";
import { css } from "../css.ts";
import { t } from "../text.ts";
import "../styles/bill-grid.css";

/** A month's bar: `solidCents` the bills paid and known to come, `estimateCents` the ones whose sum is a guess, drawn lighter on top. */
export interface MonthBar {
  month: string;
  solidCents: number;
  estimateCents: number;
}

/** Twelve bars, one a month, each as tall as the month's bills against the heaviest month; a tap picks the month. */
export function MonthBars({ bars, picked, onPick }: { bars: readonly MonthBar[]; picked: string; onPick: (month: string) => void }) {
  const reach = Math.max(1, ...bars.map((b) => b.solidCents + b.estimateCents));
  return (
    <div className="mb-bars" role="group" aria-label={t("bills.months_label")}>
      {bars.map((b) => (
        <button key={b.month} type="button" className="mb-bar" aria-pressed={b.month === picked} aria-label={`${monthLong(b.month)} ${answerMoney(b.solidCents + b.estimateCents)}`} onClick={() => onPick(b.month)}>
          <span className="mb-plot" aria-hidden="true">
            <i className="mb-estimate" ref={css({ height: `${(b.estimateCents / reach) * 100}%` })} />
            <i className="mb-solid" ref={css({ height: `${(b.solidCents / reach) * 100}%` })} />
          </span>
          <span className="mb-label" aria-hidden="true">
            {monthLabel(b.month)}
          </span>
        </button>
      ))}
    </div>
  );
}
