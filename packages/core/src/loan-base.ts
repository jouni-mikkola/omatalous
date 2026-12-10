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
 * - The months are read oldest first. A row continues a run when it is within `BASE_BAND` of the run's newest row, one
 *   row of a run a month, the nearest; any other row starts a run. So a payment the rate moves a little at each review
 *   stays one run however far it drifts, and a jump to another sum starts another.
 * - A run of `MIN_BASE_MONTHS` months or more is an instalment the lender was paid. The base today is the longest
 *   such run, the one paid latest on a tie, that covers at least half of the months paid since its first and that no
 *   later month paid less than. A run that stopped is no base today: the lender is paid another way now, and the rows
 *   do not tell which. The base figure is the run's newest row.
 *
 * A month's base is its own row of an instalment run (today's base first, else the longest), else the base of the
 * month before it, never more than the month paid. What the month paid above its base is extra. With no run at all a
 * month is all base and nothing is extra.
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

  // the runs, oldest month first: the nearest pairs of a run and a row join first, and a row no run takes starts one
  const runs: Run[] = [];
  for (const month of months) {
    const rows = byMonth.get(month)!;
    const pairs = runs
      .flatMap((run) => rows.map((row) => ({ run, row, apart: Math.abs(row.cents - run.last) })))
      .filter((p) => p.apart <= p.run.last * BASE_BAND)
      .sort((a, b) => a.apart - b.apart || b.run.picks.size - a.run.picks.size);
    const joined = new Set<Run | PaidRow>();
    for (const { run, row } of pairs) {
      if (joined.has(run) || joined.has(row)) continue;
      joined.add(run).add(row);
      run.picks.set(month, row);
      run.last = row.cents;
    }
    for (const row of rows) if (!joined.has(row)) runs.push({ picks: new Map([[month, row]]), last: row.cents });
  }
  // the longest first, the one paid latest on a tie
  const lastMonth = (run: Run) => [...run.picks.keys()].at(-1)!;
  const instalments = runs.filter((run) => run.picks.size >= MIN_BASE_MONTHS).sort((a, b) => b.picks.size - a.picks.size || (lastMonth(a) < lastMonth(b) ? 1 : -1));
  if (!instalments.length) return { cents: null, months: months.map((month) => ({ month, baseCents: totalOf(month), extraCents: 0 })) };

  const paidToday = (run: Run): boolean => {
    const first = [...run.picks.keys()][0]!;
    const since = months.filter((m) => m >= first).length;
    const stopped = months.some((m) => m > lastMonth(run) && totalOf(m) < run.last * (1 - BASE_BAND));
    return run.picks.size * 2 >= since && !stopped;
  };
  const today = instalments.find(paidToday) ?? null;
  const inOrder = today === null ? instalments : [today, ...instalments.filter((run) => run !== today)];
  // before the first row of a run the base in force is that first row's
  let inForce = inOrder.map((run) => [...run.picks.entries()][0]!).reduce((a, b) => (b[0] < a[0] ? b : a))[1].cents;
  const out = months.map((month): PaidMonth => {
    const total = totalOf(month);
    const own = inOrder.find((run) => run.picks.has(month))?.picks.get(month);
    if (own) inForce = own.cents;
    const baseCents = Math.min(total, inForce);
    return { month, baseCents, extraCents: total - baseCents };
  });
  return { cents: today?.last ?? null, months: out };
}

/** Rows of about one sum in month after month: one row a month, and the sum of its newest row. */
interface Run {
  picks: Map<string, PaidRow>;
  last: number;
}
