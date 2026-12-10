// Decision: which days of a month the bills fall on and how large each is, so a heavy week and a bill that did not come are seen at once
import { daysInMonth, weekdayOf } from "@banking/core";
import { answerMoney, dayMonth, mondayFirstWeekdays } from "../format.ts";
import { t } from "../text.ts";
import "../styles/bill-grid.css";

/** A bill of the month: what the calendar draws as a block in its day's cell. */
export interface GridBill {
  /** Names the block among the month's; the pick returns it. */
  key: string;
  date: string;
  payee: string;
  cents: number;
  state: "known" | "estimate" | "paid" | "missed";
  /** A paid bill that came at another sum than expected: the charge less the expected sum. */
  diffCents?: number;
}

/** The sums where a block gets taller: the heights are four steps, so a rent and a subscription differ at a glance. */
const STEPS = [5_000, 20_000, 80_000] as const;
const heightStep = (cents: number): number => 1 + STEPS.filter((limit) => cents >= limit).length;

/** The first letters of the first two words of a payee. */
const initials = (name: string): string =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join("");

/** The sum of a block's delta: "+18 €" when a bill came at 18 € more than expected, nothing when it rounds to the same euros. */
export function billDelta(cents: number): string | null {
  const text = answerMoney(Math.abs(cents));
  return text === answerMoney(0) ? null : `${cents > 0 ? "+" : "−"}${text}`;
}

/**
 * A month as a calendar: seven columns from Monday, a row a week, today ringed and a pay day marked by a bar on the top edge of its
 * cell. Each bill is a block in the cell of its day, its height by sum in four steps, the payee in it when the cell is wide enough
 * and its initials when narrower, none at a phone's width. The state is the fill: paid solid, coming outlined, an estimate dashed,
 * a bill that did not come in the alert tone. A paid bill that came at another sum carries the difference. The bills and pays are
 * the answer's; the grid adds up nothing. A block is a button: the pick goes to `onPick`, and a second tap on it lets go.
 */
export function BillGrid({ month, bills, payDays, today, pickedKey, onPick }: { month: string; bills: readonly GridBill[]; payDays: ReadonlySet<string>; today: string; pickedKey: string | null; onPick: (key: string | null) => void }) {
  const lead = weekdayOf(`${month}-01`);
  const days = Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  return (
    <div className="bg-wrap">
      <p className="bg-weekdays" aria-hidden="true">
        {mondayFirstWeekdays().map((d) => (
          <span key={d}>{d}</span>
        ))}
      </p>
      <ol className="bg-grid" aria-label={t("bills.cal_label")}>
        {Array.from({ length: lead }, (_, i) => (
          <li key={`lead-${i}`} className="bg-cell bg-empty" aria-hidden="true" />
        ))}
        {days.map((day) => (
          <li key={day} className="bg-cell" data-today={day === today ? "" : undefined} data-pay={payDays.has(day) ? "" : undefined}>
            <span className="bg-num">{Number(day.slice(8))}</span>
            {bills
              .filter((b) => b.date === day)
              .map((b) => {
                const change = b.state === "paid" && b.diffCents !== undefined ? billDelta(b.diffCents) : null;
                return (
                  <button
                    key={b.key}
                    type="button"
                    className="bg-block"
                    data-state={b.state}
                    data-step={heightStep(b.cents)}
                    aria-pressed={b.key === pickedKey}
                    aria-label={`${b.payee} ${answerMoney(b.cents)} ${dayMonth(b.date)}`}
                    onClick={() => onPick(b.key === pickedKey ? null : b.key)}
                  >
                    <span className="bg-name">{b.payee}</span>
                    <span className="bg-initials" aria-hidden="true">
                      {initials(b.payee)}
                    </span>
                    {change && <span className="bg-delta">{change}</span>}
                  </button>
                );
              })}
          </li>
        ))}
      </ol>
    </div>
  );
}
