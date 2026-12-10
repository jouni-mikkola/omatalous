/**
 * What the front page draws as figures that no other part of the dashboard gives as one: the running month's income,
 * spending and their difference, and the payments of the next 30 days with their sum and the coming pay. Each figure is
 * read from the overview, the pace or the rows themselves, so the page adds up nothing.
 */
// Decision: where the month stands so far and what leaves the accounts in the next 30 days
import { type AheadData, type AheadRow } from "./analysis/ahead.ts";
import type { MonthPace } from "./analysis/forecast.ts";
import type { AnalysisContext } from "./analysis/context.ts";
import { addDays, daysInMonth, monthOf } from "./dates.ts";
import type { Overview } from "./overview.ts";
import type { IsoDate } from "./types.ts";

/** How many days ahead the list of coming payments reaches (the days of `AheadData.upcoming`). */
const UPCOMING_DAYS = 30;

export interface Front {
  /** The running month so far: Tulot, Menot as the chart's bar has it, and Erotus (income less spending). Null where the data does not reach the month. */
  month: {
    incomeCents: number | null;
    spendCents: number | null;
    differenceCents: number | null;
    /**
     * `spendCents` less what the month before had spent by the same day (`pace.previous.toToday`), with that month and
     * whether it is read whole (a month before that is shorter than today's day of the month). null when the two do not
     * compare day by day (`pace.previous` is null) or `spendCents` is not the pace's own sum.
     */
    spendChange: { cents: number; month: string; whole: boolean } | null;
  };
  upcoming: {
    /**
     * The next 30 days in date order: the payments (negative cents; a subscription a card is charged for is left out, the
     * card's bill holds it) and the pay to wait for when it falls in them (`source: "income"`, the expected sum, an estimate when `pay.kind` is "varies", null under
     * three pays), the pay before the payments of its day.
     */
    rows: AheadRow[];
    /** The payments of `rows` added up, in positive cents. A bill that comes monthly can fall twice in the window, so the figure is named by its dates. */
    dueCents: number;
    /** The last day of the window, 30 days after today: the figure's label names today and this day. */
    to: IsoDate;
  };
}

/**
 * The front page's figures; null when the range does not include today (`ahead` is null then), unless `endedMonth` names the
 * month of the newest row where the data stops before the running month: the figures are that month's, read the same way, and nothing is coming.
 */
export function buildFront(ctx: AnalysisContext, ahead: AheadData | null, overview: Overview, pace: MonthPace, endedMonth: string | null = null): Front | null {
  if (!ahead && !endedMonth) return null;
  const month = overview.months.find((m) => m.month === (endedMonth ?? monthOf(ctx.today)));
  const incomeCents = month?.incomeCents ?? null;
  const spendCents = month?.spendCents ?? pace.currentTotal;
  const before = pace.previous;
  const spendChange = before && spendCents === pace.currentTotal ? { cents: spendCents - before.toToday, month: before.month, whole: before.day >= daysInMonth(before.month) } : null;
  if (!ahead) return { month: { incomeCents, spendCents, differenceCents: incomeCents === null ? null : incomeCents - spendCents, spendChange }, upcoming: { rows: [], dueCents: 0, to: ctx.today } };
  const payments = ahead.upcoming.filter((r) => !r.onCard);
  const last = addDays(ctx.today, UPCOMING_DAYS);
  const { payday } = ahead;
  const pay: AheadRow[] = payday && payday.date >= ctx.today && payday.date <= last ? [{ date: payday.date, name: payday.name, category: payday.category, cents: payday.pay?.expectedCents ?? null, source: "income", pay: payday.pay }] : [];
  const at = pay.length > 0 ? payments.findIndex((r) => r.date >= pay[0]!.date) : -1;
  const rows = at < 0 ? [...payments, ...pay] : [...payments.slice(0, at), ...pay, ...payments.slice(at)];
  const dueCents = payments.reduce((sum, r) => sum + Math.abs(r.cents ?? 0), 0);
  return {
    month: { incomeCents, spendCents, differenceCents: incomeCents === null ? null : incomeCents - spendCents, spendChange },
    upcoming: { rows, dueCents, to: last },
  };
}
