/**
 * Decision: do the accounts hold out to the payday, how is the month going against the expected one, and where is the
 * household heading.
 *
 * Everything the first page (Yhteenveto) says in its four blocks, as data the page only draws: the answer (what is left
 * after the payments, per day, and on the payday as a range), the month's pace against the expected month with the
 * range of the base months, the few categories that make the difference, the findings worth acting on, and the
 * buffer. Every figure is one of the registry (`figures.ts`); the page adds up and compares no money.
 */
import { daysBetween, monthOf } from "./dates.ts";
import { type LowPoint, lowPoint, plansBeforePayday } from "./low-point.ts";
import { billCalendar } from "./reports/bill-calendar.ts";
import { type BufferGap, bufferReport } from "./reports/buffer.ts";
import type { BalanceInput, IsoDate, UserInputs } from "./types.ts";
import type { AheadBasis } from "./analysis/ahead.ts";
import type { AnalysisContext } from "./analysis/context.ts";
import type { MonthPace } from "./analysis/forecast.ts";
import { expectedFor } from "./analysis/expected.ts";
import { paydayOf, type Runway, runwayOf } from "./analysis/runway.ts";

/**
 * The answer in one word. "enough": the payments are covered and the payday's range stays above zero. "tight": the
 * payments are covered, but the lower end of the payday's range is below zero. "short": the payments are not covered, or
 * even the upper end of the range is below zero. "covered": the payments are covered, but the payday or the everyday
 * spending is not known, so nothing is said of the payday. "unknown": no balance to say it from.
 */
type Verdict = "enough" | "tight" | "short" | "covered" | "unknown";

interface HomeRunway {
  verdict: Verdict;
  /** The counted accounts today, what leaves them before the payday, what the cards owe beyond their bills and what is left (Käytettävissä). null without a balance, and without a balance of a card in view. */
  sum: { balanceCents: number; paymentsCents: number; cardDebtCents: number; freeCents: number } | null;
  /** The days from today to the day before the payday. null without a payday to count to, under one day, or with nothing free. */
  days: number | null;
  /** The expected everyday spending of a day over every account (`expectedEverydayPerDay`). 0 when it cannot be said. */
  everydayPerDayCents: number;
  /** The pay the days run to, and who pays it. null without a regular pay to wait for. */
  payday: { date: IsoDate; name: string } | null;
  /** What is left on the payday, with its range; the reason when it cannot be said. */
  leftOnPayday: Runway;
}

interface HomePace {
  month: string;
  /** The day of the month the figures run to. */
  day: number;
  daysInMonth: number;
  /** The month's spending so far. */
  spentCents: number;
  /** The expected spending to the same day. */
  expectedCents: number;
  /** `spentCents` less `expectedCents`: above zero the month has cost more than expected so far. */
  diffCents: number;
  /** The lower and the upper quartile of the base months to the same day. */
  lowCents: number;
  highCents: number;
  /** Where the month stands against that range. */
  position: "below" | "within" | "above";
  /** The month's end as the base months spent the rest of it; null for a month with no day left. `pointCents` is the one figure inside that range: what the month has cost plus the expected spending on the days left. */
  end: { lowCents: number; highCents: number; pointCents: number } | null;
  /** How many complete months the expected month is read from. */
  months: number;
}

interface HomeDirection {
  /**
   * What the running month usually costs, all its days: the expected spending (`expectedSpending`, ADR 0021) that
   * Yhteenveto sets the month against and the buffer divides by, so the page has one usual spending. One-offs are left out
   * of it. null under three complete months.
   */
  usualCents: number | null;
  /** How many complete months `usualCents` is read from. */
  months: number;
  /** Cash on checking and savings accounts in months of expected spending; negative when the card debt and the bills due exceed the cash. null without a balance or an expected level. */
  bufferMonths: number | null;
  /** Why `bufferMonths` is null: no balance of a savings or checking account, too short a history for an expected month, or an expected month with no spending. null with a figure. */
  bufferGap: BufferGap | null;
}

/** One of the next full months, as the bill calendar has it: the pays, the bills still to pay (`estimateCents` of them estimated) and what is left. */
interface HomeComing {
  /** `YYYY-MM`. */
  month: string;
  incomeCents: number;
  billsCents: number;
  /** null while a sum of the month is not known (`BillMonth.afterCents`). */
  afterCents: number | null;
  estimateCents: number;
}

/** How many months after the running one `Home.coming` lists. */
const COMING_MONTHS = 3;

export interface Home {
  /** null when the range does not include today. */
  runway: HomeRunway | null;
  /** The lowest balance from today to the payday of `runway`, with the day and a range; the reason when it cannot be said. null when the range does not include today. */
  lowPoint: LowPoint | null;
  /** null when the month has no expected figure. */
  pace: HomePace | null;
  direction: HomeDirection;
  /** The next three full months after the running one, from the bill calendar. null when the range does not include today. */
  coming: HomeComing[] | null;
}

/** The answer: what is left after the payments, per day and on the payday. */
function homeRunway(ctx: AnalysisContext, basis: Pick<AheadBasis, "ahead" | "direct" | "settling" | "planned">, plans: readonly { date: IsoDate; cents: number }[]): HomeRunway {
  const { ahead } = basis;
  const sum = ahead.balance ? { balanceCents: ahead.balance.startCents, paymentsCents: ahead.totals.leavingCents, cardDebtCents: ahead.balance.cardDebtCents, freeCents: ahead.balance.freeCents } : null;
  const left = runwayOf(ctx, basis, plans);
  const payday = paydayOf(ahead);
  // the days from today to the day before the payday, as the runway counts them, also when the everyday spending is not known
  const days = payday ? daysBetween(ahead.from, payday.date) : null;
  const spread = sum && days !== null && days > 0 && sum.freeCents > 0;
  const verdict: Verdict = !sum ? "unknown" : sum.freeCents < 0 || (left.known && left.highCents < 0) ? "short" : left.known && left.lowCents < 0 ? "tight" : left.known ? "enough" : "covered";
  return {
    verdict,
    sum,
    days: spread ? days : null,
    everydayPerDayCents: ahead.everydayPerDayCents,
    payday,
    leftOnPayday: left,
  };
}

/** The month so far against the expected month; null without an expected month or before the 1st. */
function homePace(pace: MonthPace): HomePace | null {
  const { expected } = pace;
  const day = pace.current.reduce<number>((n, v, i) => (v === null ? n : i + 1), 0);
  if (!expected || day === 0) return null;
  const lowCents = expected.low[day - 1]!;
  const highCents = expected.high[day - 1]!;
  // the range and the point come from different sums (quartile months vs summed category expectations), so the point is
  // held inside the range: a card never shows an estimate outside the span drawn next to it
  const end = pace.projection
    ? {
        lowCents: pace.projection.low.at(-1)!,
        highCents: pace.projection.high.at(-1)!,
        pointCents: Math.min(
          pace.projection.high.at(-1)!,
          Math.max(pace.projection.low.at(-1)!, pace.currentTotal + expected.curve.at(-1)! - expected.toToday),
        ),
      }
    : null;
  return {
    month: pace.month,
    day,
    daysInMonth: pace.daysInMonth,
    spentCents: pace.currentTotal,
    expectedCents: expected.toToday,
    diffCents: expected.diffCents,
    lowCents,
    highCents,
    position: pace.currentTotal < lowCents ? "below" : pace.currentTotal > highCents ? "above" : "within",
    end,
    months: expected.months,
  };
}

/** The month's usual spending and the buffer the accounts hold against it. */
function homeDirection(ctx: AnalysisContext, balances: readonly BalanceInput[], inputs: UserInputs): HomeDirection {
  const buffer = bufferReport(ctx, balances, inputs);
  return {
    usualCents: buffer.expectedSpendCents,
    months: expectedFor(ctx, monthOf(ctx.today))?.months.length ?? 0,
    bufferMonths: buffer.bufferMonths,
    bufferGap: buffer.bufferMonths === null ? buffer.bufferGap : null,
  };
}

/** What `buildHome` reads from the dashboard's own parts, so nothing is worked out twice. */
interface HomeInput {
  /** The window of the payments and the balance; null when the range does not include today. */
  basis: Pick<AheadBasis, "ahead" | "direct" | "settling" | "checking" | "pays" | "planned"> | null;
  pace: MonthPace;
  balances: readonly BalanceInput[];
  inputs: UserInputs;
}

/** The days from today to the payday of the answer, both included: the walk of the first page ends where Jää palkkapäivänä does. Without a payday the figure has no answer and the default stands. */
function lowPointDays(ahead: Pick<AheadBasis["ahead"], "reason" | "payday" | "from">): number | undefined {
  const payday = paydayOf(ahead);
  return payday ? daysBetween(ahead.from, payday.date) + 1 : undefined;
}

/** The first page's answer, month and buffer. */
export function buildHome(ctx: AnalysisContext, { basis, pace, balances, inputs }: HomeInput): Home {
  const homePaced = homePace(pace);
  const calendar = basis ? billCalendar(ctx, inputs, balances) : null;
  return {
    runway: basis && calendar ? homeRunway(ctx, basis, plansBeforePayday(calendar, basis.ahead)) : null,
    lowPoint: basis && calendar ? lowPoint(ctx, basis, balances, inputs, lowPointDays(basis.ahead), calendar) : null,
    pace: homePaced,
    direction: homeDirection(ctx, balances, inputs),
    coming: calendar
      ? calendar.months.slice(1, 1 + COMING_MONTHS).map(({ month, incomeCents, billsCents, afterCents, estimateCents }) => ({ month, incomeCents, billsCents, afterCents, estimateCents }))
      : null,
  };
}
