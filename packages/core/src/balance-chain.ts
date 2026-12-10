/**
 * The bank's own running balance as a check of an account's rows. A bank that keeps one sends, with each booked row,
 * the balance after it. Each row is then a step from "balance after minus amount" to "balance after", and the rows of an
 * account form one chain: a day opens where the day before closed. A row that was lost leaves a step with no row, and a
 * row stored twice makes a day with two openings. Pure: it reads the rows it is given and writes nothing.
 *
 * The order of rows inside a day is not known and not needed: the opening of a day is the one "before" no row of the day
 * ends on, its close the one "after" no row starts from. A bank that sends no balance on a row gives nothing to chain,
 * so an account with no such row has no answer (null), and the check says nothing about days before the first row
 * that carries a balance. A row without a balance between two that carry one is counted as a stored row of that step
 * (a file's row of a day the bank also covers): the step is right when the bank's change is the sum of them.
 */
import type { ReconcileResult } from "./reconcile.ts";
import type { IsoDate } from "./types.ts";

/** One booked row of the account; `balanceAfterCents` null when its source sent none. */
export interface ChainRow {
  bookingDate: IsoDate;
  amountCents: number;
  balanceAfterCents: number | null;
}

interface RowChainBreak {
  /** The day the chain does not reach from the balance before it. */
  day: IsoDate;
  /**
   * What the bank's balance moved from the close before to this day's opening, less the stored rows of that step:
   * above zero when money in is missing or money out is stored too many times, below zero the other way. Null when
   * the day itself does not chain, so there is no one opening to measure from.
   */
  diffCents: number | null;
}

export interface RowChain {
  /** The rows that carry a balance. */
  rows: number;
  fromDay: IsoDate;
  toDay: IsoDate;
  /** Oldest first; empty when every row follows from the one before. */
  breaks: RowChainBreak[];
  /**
   * False when the days break too often for the balances to be a check at all: a bank whose running balance does not
   * follow the booking days says nothing about lost rows, and the answer is then not read.
   */
  usable: boolean;
}

/** A chain with more breaks than this, and than this share of its days, is a bank's habit and no finding. */
const MAX_BREAKS = 3;
const MAX_BREAK_SHARE = 0.02;

/** `a` without one of each element of `b`. */
function without(a: readonly number[], b: readonly number[]): number[] {
  const left = new Map<number, number>();
  for (const x of b) left.set(x, (left.get(x) ?? 0) + 1);
  return a.filter((x) => {
    const n = left.get(x) ?? 0;
    if (n) left.set(x, n - 1);
    return !n;
  });
}

export function rowBalanceChain(rows: readonly ChainRow[]): RowChain | null {
  const days = new Map<IsoDate, { befores: number[]; afters: number[] }>();
  let count = 0;
  for (const r of rows) {
    if (r.balanceAfterCents === null) continue;
    count++;
    const day = days.get(r.bookingDate) ?? { befores: [], afters: [] };
    day.befores.push(r.balanceAfterCents - r.amountCents);
    day.afters.push(r.balanceAfterCents);
    days.set(r.bookingDate, day);
  }
  if (!count) return null;
  const order = [...days.keys()].sort();
  const fromDay = order[0]!;
  const toDay = order[order.length - 1]!;
  // the rows with no balance, summed by the first day with a balance on or after theirs: they belong to the step that ends there
  const loose = new Map<IsoDate, number>();
  for (const r of rows) {
    if (r.balanceAfterCents !== null || r.bookingDate <= fromDay || r.bookingDate > toDay) continue;
    const step = order.find((d) => d >= r.bookingDate)!;
    loose.set(step, (loose.get(step) ?? 0) + r.amountCents);
  }

  const breaks: RowChainBreak[] = [];
  /** Where the day before closed; null while not known (the start, or after a day that does not chain). */
  let closed: number | null = null;
  for (const day of order) {
    const { befores, afters } = days.get(day)!;
    const opens = without(befores, afters);
    const closes = without(afters, befores);
    if (opens.length === 1 && closes.length === 1) {
      const diff = closed === null ? 0 : opens[0]! - closed - (loose.get(day) ?? 0);
      if (diff !== 0) breaks.push({ day, diffCents: diff });
      closed = closes[0]!;
    } else if (!opens.length && !closes.length) {
      // the day's rows cancel out: it closes where it opened, which is one of the day's balances
      if (closed === null) continue;
      const opened: number = closed + (loose.get(day) ?? 0);
      if (befores.includes(opened)) closed = opened;
      else {
        breaks.push({ day, diffCents: null });
        closed = null;
      }
    } else {
      breaks.push({ day, diffCents: null });
      closed = null;
    }
  }
  return { rows: count, fromDay, toDay, breaks, usable: breaks.length <= Math.max(MAX_BREAKS, order.length * MAX_BREAK_SHARE) };
}

/**
 * The answer of `reconcile` with the row chain beside it, and one verdict of the two: a break in a usable chain is a
 * difference whatever the balances of the days say, and a chain with no break proves the rows where the days' balances
 * cannot say yet. A result the days' balances proved or refuted stays as it is otherwise.
 */
export function withRowChain(result: ReconcileResult, chain: RowChain | null): ReconcileResult {
  if (!chain?.usable) return result;
  if (chain.breaks.length) return { ...result, chain, status: "differs" };
  if (result.status !== "unknown" || chain.rows < 2) return { ...result, chain };
  return { ...result, chain, status: "proved", reason: null, provedFrom: chain.fromDay, provedTo: chain.toDay };
}
