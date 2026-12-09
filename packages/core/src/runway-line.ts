// Decision: how the balance of the next 30 days runs from today through the payday, as a line the front page only draws
import type { NytAnswer } from "./analysis/nyt.ts";
import type { Runway } from "./analysis/runway.ts";
import { daysBetween } from "./dates.ts";

type KnownRunway = Extract<Runway, { known: true }>;

/** A list that runs short only because the everyday spending is expected on the checking accounts while a card is in use: told as the two figures, not as a shortfall. */
export function cardCovers(runway: KnownRunway): boolean {
  const { parts } = runway;
  // the sum is its parts, so a sum no lower than the accounts' own everyday spending means the balance holds every payment before
  // the payday, a card's bill and the purchases it holds included (`billedCents` leaves the accounts and stays a shortfall)
  return runway.leftCents < 0 && runway.leftCents >= -runway.everydayCents && (parts.cardBills.count > 0 || parts.pacedCards.count > 0 || parts.laterCards.count > 0);
}

/** What the line starts from and where the pay meets it. */
export interface RunwayStart {
  balanceCents: number;
  leftCents: number;
  paydayDate: string;
}

/** The start of the line from the answers of the hero: the runway when it is known, else the sum Käytettävissä leaves; null while the sum is unknown. */
export function runwayStart(runway: Runway | undefined, left: NytAnswer["left"] | undefined): RunwayStart | null {
  if (runway?.known) {
    if (cardCovers(runway)) return { balanceCents: runway.parts.balanceCents, leftCents: runway.parts.balanceCents, paydayDate: runway.payday.date };
    return { balanceCents: runway.balanceCents, leftCents: runway.leftCents, paydayDate: runway.payday.date };
  }
  if (left?.known) return { balanceCents: left.balanceCents, leftCents: left.leftCents, paydayDate: left.payday.date };
  return null;
}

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
  /** The balance once the pay is in and before the bills of the day go out. */
  afterPayCents: number;
  afterCents: number;
  names: string[];
}

export interface RunwayLine {
  /** The balance as a line of points: a slope to the payday, then a vertical step for each day with money moving, then flat to the last day. */
  points: { day: number; cents: number }[];
  /** The days the line spans. */
  span: number;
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
export function runwayLine(input: RunwayStart & { today: string; rows: readonly RunwayRow[]; span: number }): RunwayLine {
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
    const afterPayCents = level + inCents;
    level += inCents + outCents;
    if (outCents !== 0) points.push({ day, cents: level });
    steps.push({ day, date, inCents, outCents, afterPayCents, afterCents: level, names: onDay.map((r) => r.name) });
  }
  if (points.at(-1)!.day < span) points.push({ day: span, cents: level });
  const values = points.map((p) => p.cents);
  return { points, span, paydayDay, estimateEnd: paydayDay > 0 ? 1 : 0, steps, before, low: Math.min(0, ...values), high: Math.max(0, ...values) };
}
