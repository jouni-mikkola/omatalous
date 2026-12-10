/**
 * The base instalment of a lender's payments and what was paid on top of it. This file is the one owner of the split
 * (ADR 0004): the debt payments chart, the payment a loan form is filled with and every forecast of a debt payment
 * read it here.
 *
 * A household pays some loans the same sum every month and adds to it when it can: a base of 400 euros, 2 500 in one
 * month. Which part repeats is the base, and only the base is expected again. No figure here is a mean or a median: the
 * base is a sum the lender was really paid, and the rest of a month is what was paid on top.
 *
 * How the base is found:
 * - The months of the rows are read one sum at a time. A sum gathers the months that have a row within `BASE_BAND` of
 *   it, one row a month, the nearest.
 * - The sum with the most months is the base, the one paid latest on a tie, when it has `MIN_BASE_MONTHS` months, at
 *   least half of the months paid since its first, and no later month that paid less than it. A base that stopped is no
 *   base: the lender is paid another way now, and the rows do not tell which.
 * - The base figure is the newest row of those months, so a payment the rate has moved reads as it is paid today.
 *
 * A month's base is its own row of the base, else the base of the month before it, never more than the month paid. What
 * the month paid above its base is extra. With no base a month is all base and nothing is extra.
 */
import { monthOf } from "./dates.ts";
import type { IsoDate } from "./types.ts";

/** How far a row may be from a sum and still be a payment of it: a rate review moves an annuity by a few percent. */
const BASE_BAND = 0.05;
/** Two months of one sum could be two purchases. */
const MIN_BASE_MONTHS = 3;

/** One payment to a lender: its day and what was paid, positive. */
export interface PaidRow {
  date: IsoDate;
  cents: number;
}

/** What one month paid a lender, split. `baseCents + extraCents` is the month's sum, to the cent. */
export interface PaidMonth {
  month: string;
  baseCents: number;
  extraCents: number;
}

export interface BaseInstalment {
  /** The base as it is paid today, null when the rows show none. */
  cents: number | null;
  /** Every month with a payment, oldest first. */
  months: PaidMonth[];
}

/** The base instalment of a lender's payments and each paid month's split (the file comment has the rule). */
export function baseInstalment(rows: readonly PaidRow[]): BaseInstalment {
  const byMonth = new Map<string, PaidRow[]>();
  for (const row of rows) {
    if (row.cents <= 0) continue;
    const month = monthOf(row.date);
    byMonth.set(month, [...(byMonth.get(month) ?? []), row]);
  }
  const months = [...byMonth.keys()].sort();
  const totalOf = (month: string) => byMonth.get(month)!.reduce((sum, r) => sum + r.cents, 0);

  /** The months that have a row of this sum, each with its nearest row. */
  const gather = (cents: number): Map<string, PaidRow> => {
    const picks = new Map<string, PaidRow>();
    for (const month of months) {
      let best: PaidRow | undefined;
      for (const row of byMonth.get(month)!) {
        const apart = Math.abs(row.cents - cents);
        if (apart <= cents * BASE_BAND && (best === undefined || apart < Math.abs(best.cents - cents))) best = row;
      }
      if (best) picks.set(month, best);
    }
    return picks;
  };
  const newestOf = (picks: ReadonlyMap<string, PaidRow>): PaidRow => [...picks.values()].reduce((a, b) => (b.date > a.date ? b : a));

  let base: { cents: number; picks: Map<string, PaidRow> } | null = null;
  for (const cents of [...new Set([...byMonth.values()].flat().map((r) => r.cents))].sort((a, b) => b - a)) {
    const picks = gather(cents);
    if (picks.size < MIN_BASE_MONTHS) continue;
    if (base === null || picks.size > base.picks.size || (picks.size === base.picks.size && newestOf(picks).date > newestOf(base.picks).date)) base = { cents, picks };
  }
  if (base !== null) {
    const picked = [...base.picks.keys()];
    const first = picked[0]!;
    const last = picked.at(-1)!;
    const since = months.filter((m) => m >= first).length;
    const floor = newestOf(base.picks).cents * (1 - BASE_BAND);
    const stopped = months.some((m) => m > last && totalOf(m) < floor);
    if (base.picks.size * 2 < since || stopped) base = null;
  }
  if (base === null) return { cents: null, months: months.map((month) => ({ month, baseCents: totalOf(month), extraCents: 0 })) };

  const firstPick = base.picks.get([...base.picks.keys()][0]!)!.cents;
  let inForce = firstPick;
  const out = months.map((month): PaidMonth => {
    const total = totalOf(month);
    const own = base!.picks.get(month);
    if (own) inForce = own.cents;
    const baseCents = Math.min(total, own?.cents ?? inForce);
    return { month, baseCents, extraCents: total - baseCents };
  });
  return { cents: newestOf(base.picks).cents, months: out };
}
