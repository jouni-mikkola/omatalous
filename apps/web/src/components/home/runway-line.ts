import { daysBetween } from "@banking/core";

/** A payment or a pay of the coming days, as `front.upcoming.rows` has it. */
interface RunwayRow {
  date: string;
  name: string;
  cents: number | null;
}

/** A day on which money moves after the payday: what came in, what went out and the balance after both. */
export interface RunwayStep {
  day: number;
  date: string;
  inCents: number;
  outCents: number;
  afterCents: number;
  names: string[];
}

export interface RunwayLine {
  /** The balance as a line of points: a slope to the payday, then a vertical step for each day with money moving, then flat to the last day. */
  points: { day: number; cents: number }[];
  /** The day of the payday, 0 for today. */
  paydayDay: number;
  /** The index in `points` where the balance meets the payday: up to it the line is an estimate, from it only the known payments move it. */
  estimateEnd: number;
  steps: RunwayStep[];
  /** A payment before the payday, on the slope: it is already in the balance the payday meets. */
  before: { day: number; cents: number; name: string }[];
  /** The lowest and the highest balance, the zero line included. */
  low: number;
  high: number;
}

/**
 * The balance from today over `span` days: it slopes from the balance now to what is left on the payday (the figure of
 * the hero already holds the payments before the payday and the everyday spending), then each day with a pay or a bill
 * is one step. After the payday only the known payments move it. A pay comes before the bills of its day.
 */
export function runwayLine(input: { today: string; balanceCents: number; leftCents: number; paydayDate: string; rows: readonly RunwayRow[]; span: number }): RunwayLine {
  const { today, balanceCents, leftCents, paydayDate, rows, span } = input;
  const dayOf = (date: string) => Math.max(0, Math.min(span, daysBetween(today, date)));
  const paydayDay = dayOf(paydayDate);
  const points = [{ day: 0, cents: paydayDay === 0 ? leftCents : balanceCents }];
  if (paydayDay > 0) points.push({ day: paydayDay, cents: leftCents });
  const slope = (day: number) => balanceCents + ((leftCents - balanceCents) * day) / Math.max(1, paydayDay);
  const known = rows.filter((r): r is RunwayRow & { cents: number } => r.cents !== null && r.cents !== 0);
  const before = known.filter((r) => r.date < paydayDate && r.cents < 0).map((r) => ({ day: dayOf(r.date), cents: Math.round(slope(dayOf(r.date))), name: r.name }));
  const dates = [...new Set(known.filter((r) => r.date >= paydayDate).map((r) => r.date))].sort();
  const steps: RunwayStep[] = [];
  let level = leftCents;
  for (const date of dates) {
    const day = dayOf(date);
    const onDay = known.filter((r) => r.date === date);
    const inCents = onDay.filter((r) => r.cents > 0).reduce((sum, r) => sum + r.cents, 0);
    const outCents = onDay.filter((r) => r.cents < 0).reduce((sum, r) => sum + r.cents, 0);
    const last = points.at(-1)!;
    if (last.day !== day || last.cents !== level) points.push({ day, cents: level });
    if (inCents !== 0) points.push({ day, cents: level + inCents });
    level += inCents + outCents;
    if (outCents !== 0) points.push({ day, cents: level });
    steps.push({ day, date, inCents, outCents, afterCents: level, names: onDay.map((r) => r.name) });
  }
  if (points.at(-1)!.day < span) points.push({ day: span, cents: level });
  const values = points.map((p) => p.cents);
  return { points, paydayDay, estimateEnd: paydayDay > 0 ? 1 : 0, steps, before, low: Math.min(0, ...values), high: Math.max(0, ...values) };
}
