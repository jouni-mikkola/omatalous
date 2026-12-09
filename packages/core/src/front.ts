/**
 * What the front page draws as tiles and cards that no other part of the dashboard gives as one figure: the running
 * month's income, spending and their difference, the payments of the next 30 days with their sum and the coming pay, the
 * latest rows and the findings that stand out. Each figure is read from the overview, the pace or the rows themselves, so the page adds up nothing.
 */
// Decision: where the month stands so far, what leaves the accounts in the next 30 days and what the accounts just did
import { type AheadData, type AheadRow } from "./analysis/ahead.ts";
import type { AnalysisContext } from "./analysis/context.ts";
import type { MonthPace } from "./analysis/forecast.ts";
import { getCategory } from "./categories.ts";
import { categoryLabel } from "./category-names.ts";
import { addDays, monthOf } from "./dates.ts";
import { buildInsights, type Insight } from "./insights.ts";
import { type RunwayLine, runwayLine, type RunwayStart } from "./runway-line.ts";
import { DEFAULT_LANGUAGE, type Language } from "./locale.ts";
import { SAME_UNDER_CENTS } from "./thresholds.ts";
import type { Overview } from "./overview.ts";
import { type IsoDate, NO_INPUTS, type UserInputs } from "./types.ts";

/** How many of the latest rows the front page lists. */
const LATEST_ROWS = 6;
/** How many days ahead the list of coming payments reaches (the days of `AheadData.upcoming`). */
const UPCOMING_DAYS = 30;

interface FrontLatest {
  id: string;
  date: IsoDate;
  name: string;
  /** The category in the reader's language. */
  category: string;
  /** The colour the category has on every page (`categoryTints`); null for a category outside the six largest. */
  tint: number | null;
  cents: number;
}

export interface Front {
  /** The running month so far: Tulot, Menot as the chart's bar has it, and Erotus (income less spending). Null where the data does not reach the month. */
  month: {
    incomeCents: number | null;
    spendCents: number | null;
    differenceCents: number | null;
    /** `spendCents` less the month before's spending by the same day (`pace.previous`); null when the months do not compare day by day, or the change is under `SAME_UNDER_CENTS`. */
    spendChangeCents: number | null;
  };
  upcoming: {
    /**
     * The next 30 days in date order: the payments (negative cents; a subscription a card is charged for is left out, the
     * card's bill holds it) and the pay to wait for when it falls in them (`source: "income"`, the usual sum, null under
     * three pays), the pay before the payments of its day.
     */
    rows: AheadRow[];
    /** The payments of `rows` added up, in positive cents. */
    dueCents: number;
    /** The pay of `rows` and what the payments from its day on take of it, in positive cents; null without a pay sum in the rows. */
    payday: { date: IsoDate; payCents: number; billsCents: number; leftCents: number } | null;
    /** The balance of the next 30 days as a line the hero draws (the slope to the payday, a step for each pay and bill); null while the sum left on the payday is not known. */
    line: RunwayLine | null;
  };
  /** The latest booked rows that are no transfer, newest first. */
  latest: FrontLatest[];
  /** What stands out, at most five, the most costly first (`buildInsights`); empty when nothing does. */
  insights: Insight[];
}

/** The front page's figures; null when the range does not include today (`ahead` is null then). */
export function buildFront(ctx: AnalysisContext, ahead: AheadData | null, overview: Overview, pace: MonthPace, lang: Language = DEFAULT_LANGUAGE, start: RunwayStart | null = null, tints: ReadonlyMap<string, number> = new Map(), inputs: UserInputs = NO_INPUTS): Front | null {
  if (!ahead) return null;
  const month = overview.months.find((m) => m.month === monthOf(ctx.today));
  const incomeCents = month?.incomeCents ?? null;
  const spendCents = month?.spendCents ?? pace.currentTotal;
  const payments = ahead.upcoming.filter((r) => !r.onCard);
  const last = addDays(ctx.today, UPCOMING_DAYS);
  const { payday } = ahead;
  const pay: AheadRow[] = payday && payday.date >= ctx.today && payday.date <= last ? [{ date: payday.date, name: payday.name, category: null, cents: payday.pay?.usualCents ?? null, source: "income" }] : [];
  const at = pay.length > 0 ? payments.findIndex((r) => r.date >= pay[0]!.date) : -1;
  const rows = at < 0 ? [...payments, ...pay] : [...payments.slice(0, at), ...pay, ...payments.slice(at)];
  const due = (list: AheadRow[]) => list.reduce((sum, r) => sum + (r.source === "income" ? 0 : Math.abs(r.cents ?? 0)), 0);
  const payCents = pay[0]?.cents ?? null;
  const billsCents = pay[0] ? due(payments.filter((r) => r.date >= pay[0]!.date)) : 0;
  const sameDay = pace.previous !== null && pace.previous.day === Number(ctx.today.slice(8));
  const change = sameDay && spendCents !== null ? spendCents - pace.previous!.toToday : null;
  const latest = ctx.txs
    .filter((t) => t.status === "booked" && !t.isTransfer && !ctx.loanAccounts.has(t.accountId))
    .slice(-LATEST_ROWS)
    .reverse()
    .map((t): FrontLatest => ({ id: t.id, date: t.bookingDate, name: t.merchant, category: categoryLabel(getCategory(t.category), lang), tint: tints.get(t.category) ?? null, cents: t.amountCents }));
  return {
    month: { incomeCents, spendCents, differenceCents: incomeCents === null ? null : incomeCents - spendCents, spendChangeCents: change !== null && Math.abs(change) >= SAME_UNDER_CENTS ? change : null },
    upcoming: {
      rows,
      dueCents: due(payments),
      payday: payCents === null ? null : { date: pay[0]!.date, payCents, billsCents, leftCents: payCents - billsCents },
      line: start && runwayLine({ ...start, today: ctx.today, rows, span: UPCOMING_DAYS }),
    },
    latest,
    insights: buildInsights(ctx, inputs, lang, tints),
  };
}
