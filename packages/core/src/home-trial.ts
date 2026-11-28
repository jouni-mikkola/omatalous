/**
 * Decision: whether moving one bill past the payday, or spending a different sum a day, gets the household's money to
 * the payday, so it tries the change before it makes it.
 *
 * A trial reruns the walk of `lowPoint` (its `line` and `steps`) with changes the household names, and nothing else: the
 * balance of today, the payments and pays and the expected spending of each day are the walk's own, so with no change the
 * trial is the walk to the cent. It reads and writes nothing outside its arguments; the page keeps no trial.
 *
 * The spending of each day is read back from the line (the fall between a day's last corner and the next day's first),
 * with its range. A daily level replaces the everyday part of it: each day's spending moves by the level less
 * `usualDailyCents`, so the card purchases that fall on a bill's day stay as they are, and the usual level is no change.
 * A bill moved to a later day is paid then; moved to the last day of a walk that ends on the payday, or past it, it
 * leaves the walk, as a payment on the payday does in `lowPoint` (paid from the pay).
 */
import { addDays, daysBetween } from "./dates.ts";
import type { LowPoint } from "./low-point.ts";
import { type MoneyEnds, moneyEnds } from "./money-ends.ts";
import type { IsoDate } from "./types.ts";

type KnownLowPoint = Extract<LowPoint, { known: true }>;
type Corner = KnownLowPoint["line"][number];
type Step = KnownLowPoint["steps"][number];

/** The part of the walk a trial needs. */
export type TrialSource = Pick<KnownLowPoint, "line" | "steps" | "startCents" | "spending">;

export interface TrialChange {
  /** A payment of the walk (its index in `steps`) paid on another day: a day after the walk's last takes it out of the walk. */
  move?: { step: number; to: IsoDate };
  /** The everyday spending of a day, in cents, in place of the usual one (`usualDailyCents`). */
  dailyCents?: number;
}

/** The walk with the change made: the fields of `lowPoint` the chart reads, and the two answers the first page gives. */
export type Trial = Pick<KnownLowPoint, "date" | "cents" | "lowCents" | "highCents" | "line" | "steps"> & {
  /** The balance of the payday before its pay lands: Jää palkkapäivänä. */
  leftOnPaydayCents: number;
  /** The day the money runs out and the payment that takes it there, null while it lasts to the payday. */
  ends: MoneyEnds | null;
};

interface Spent {
  cents: number;
  lowCents: number;
  highCents: number;
}

/** The first and last corner of each day of the line. */
function cornersByDay(line: TrialSource["line"]): Map<IsoDate, { first: Corner; last: Corner }> {
  const days = new Map<IsoDate, { first: Corner; last: Corner }>();
  for (const c of line) days.set(c.date, { first: days.get(c.date)?.first ?? c, last: c });
  return days;
}

/** The spending taken off on arriving on each day after the first, read back from the line: the corner a day opens with is the day before's last, less that spending. */
function spendingByDay(line: TrialSource["line"]): Map<IsoDate, Spent> {
  const days = cornersByDay(line);
  const spent = new Map<IsoDate, Spent>();
  for (const [day, { first }] of days) {
    const before = days.get(addDays(day, -1));
    if (before) spent.set(day, { cents: before.last.cents - first.cents, lowCents: before.last.highCents - first.highCents, highCents: before.last.lowCents - first.lowCents });
  }
  return spent;
}

/**
 * The everyday spending of a day in the walk, in whole cents, as the mean of its days: what the walk takes off between
 * the days less the card purchases `lowPoint` puts on a day of their own. 0 when the walk takes none off, so no level
 * of spending is a thing to try.
 */
export function usualDailyCents(walk: TrialSource): number {
  const days = spendingByDay(walk.line);
  if (days.size === 0) return 0;
  const total = [...days.values()].reduce((sum, s) => sum + s.cents, 0);
  const cards = walk.spending.reduce((sum, s) => (s.kind === "cards" ? sum - s.cents : sum), 0);
  return Math.max(0, Math.round((total - cards) / days.size));
}

/**
 * The payment that breaks the line: the one `moneyEnds` names, as the index of its step; null while the money lasts to
 * the payday or the spending between the days takes it below zero.
 */
export function breakingStep(walk: Pick<KnownLowPoint, "line" | "steps">, payday: IsoDate): number | null {
  const ends = moneyEnds(walk, payday);
  if (ends === null || ends.payee === null) return null;
  const { date } = ends;
  let found: number | null = null;
  walk.steps.forEach((s, i) => {
    if (s.date === date && s.cents < 0 && (found === null || s.cents < walk.steps[found]!.cents)) found = i;
  });
  return found;
}

/** The payments a trial can move: the steps (by index) that pay out on a day before the payday, the breaking one among them. */
export function movableSteps(walk: Pick<KnownLowPoint, "steps">, payday: IsoDate): number[] {
  return walk.steps.flatMap((s, i) => (s.cents < 0 && s.date < payday && !s.cardDebt ? [i] : []));
}

/** `walk` with `change` made, on the walk that ends on `payday`. The same walk comes back for no change. */
export function trialWalk(walk: TrialSource, payday: IsoDate, change: TrialChange): Trial {
  const first = walk.line[0]!.date;
  const last = walk.line[walk.line.length - 1]!.date;
  const days = Array.from({ length: daysBetween(first, last) + 1 }, (_, i) => addDays(first, i));

  const usual = usualDailyCents(walk);
  const shift = change.dailyCents === undefined ? 0 : change.dailyCents - usual;
  const arrivals = spendingByDay(walk.line);
  // what has gone on spending by the end of each day, the mean and its range, a day's own taken off on arriving on it
  const spentBy = new Map<IsoDate, Spent>();
  let spent: Spent = { cents: 0, lowCents: 0, highCents: 0 };
  for (const day of days) {
    const arrived = arrivals.get(day);
    if (arrived) {
      const cents = Math.max(0, arrived.cents + shift);
      const by = cents - arrived.cents;
      spent = { cents: spent.cents + cents, lowCents: spent.lowCents + Math.max(0, arrived.lowCents + by), highCents: spent.highCents + Math.max(0, arrived.highCents + by) };
    }
    spentBy.set(day, spent);
  }

  let steps: Step[] = walk.steps;
  const { move } = change;
  const moved = move ? walk.steps[move.step] : undefined;
  if (move && moved && moved.cents < 0) {
    const to = move.to < first ? first : move.to;
    const rest = walk.steps.filter((_, i) => i !== move.step);
    const leaves = to > last || (to === last && last === payday);
    const placed = { ...moved, date: to };
    // a payment is met before a pay of its day
    const at = rest.findIndex((s) => s.date > to || (s.date === to && s.cents >= 0));
    steps = leaves ? rest : at < 0 ? [...rest, placed] : [...rest.slice(0, at), placed, ...rest.slice(at)];
  }

  const sum = (keep: (s: Step) => boolean) => steps.reduce((total, s) => (keep(s) ? total + s.cents : total), 0);
  // what the payments and pays have left by a day's payments: a pay counts from the day after its own
  const heldOn = (day: IsoDate) => walk.startCents + sum((s) => s.cents > 0 && s.date < day) + sum((s) => s.cents < 0 && s.date <= day);
  const paidIn = (day: IsoDate) => sum((s) => s.cents > 0 && s.date === day);
  const corner = (date: IsoDate, held: number): Corner => {
    const s = spentBy.get(date)!;
    return { date, cents: held - s.cents, lowCents: held - s.highCents, highCents: held - s.lowCents };
  };
  const same = (a: Corner, b: Corner) => a.cents === b.cents && a.lowCents === b.lowCents && a.highCents === b.highCents;
  const line: Corner[] = [];
  for (const day of days) {
    const before = addDays(day, -1);
    const opened = corner(day, heldOn(before) + paidIn(before));
    const paid = corner(day, heldOn(day));
    const landed = corner(day, heldOn(day) + paidIn(day));
    if (day > first && !same(opened, paid)) line.push(opened);
    line.push(paid);
    if (!same(paid, landed)) line.push(landed);
  }

  // the balance each step has after it: the day's opening, then the steps of the day in order
  const opening = new Map<IsoDate, number>(days.map((day) => [day, day === first ? walk.startCents : heldOn(addDays(day, -1)) + paidIn(addDays(day, -1)) - spentBy.get(day)!.cents]));
  const running = new Map<IsoDate, number>();
  const walked = steps.map((s) => {
    const rowAfterCents = (running.get(s.date) ?? opening.get(s.date)!) + s.cents;
    running.set(s.date, rowAfterCents);
    return { ...s, rowAfterCents, afterCents: heldOn(s.date) + paidIn(s.date) - spentBy.get(s.date)!.cents };
  });

  // the figure is read as `lowPoint` reads it: the first lowest balance by a day's payments, among the days of a payment or a pay and the last
  const checked = new Set<IsoDate>([last, ...steps.map((s) => s.date)]);
  const lows = days.filter((day) => checked.has(day)).map((day) => corner(day, heldOn(day)));
  const lowest = lows.reduce((min, c) => (c.cents < min.cents ? c : min), lows[0]!);
  const onPayday = line.filter((c) => c.date === payday);
  return {
    date: lowest.date,
    cents: lowest.cents,
    lowCents: Math.min(...lows.map((c) => c.lowCents)),
    highCents: Math.min(...lows.map((c) => c.highCents)),
    line,
    steps: walked,
    leftOnPaydayCents: onPayday.length > 0 ? Math.min(...onPayday.map((c) => c.cents)) : lowest.cents,
    ends: moneyEnds({ line, steps: walked }, payday),
  };
}
