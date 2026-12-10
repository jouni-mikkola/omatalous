/**
 * The range a loan may owe, read from its payments and the fixings: made-up annuities on two reference rates, paid as a
 * bank sets the payment again at each review, with a made-up path of fixings. The range holds the balance the rows were
 * made from, and nothing is said where the rows or the fixings cannot tell.
 */
import { describe, expect, it } from "vitest";
import { addDays, addMonthsToDate } from "../src/dates.ts";
import { estimateLoanBalance } from "../src/loan-estimate.ts";
import type { Fixings, RatePath } from "../src/types.ts";

/** A fixing each day from `from`, moving as `milliOn` says by the day's number. */
const pathOf = (from: string, days: number, milliOn: (day: number) => number): RatePath => Array.from({ length: days }, (_, d) => [addDays(from, d), Math.round(milliOn(d))] as const);

/** A reference rate that rises, turns and falls, so no two reviews move the payment alike. */
const wave = (d: number) => 2400 + 900 * Math.sin(d / 140) + d * 0.35;
const fixings: Fixings = { euribor_3: pathOf("2023-06-01", 1300, wave), euribor_6: pathOf("2023-06-01", 1300, (d) => wave(d) + 150) };

/**
 * The payments of an annuity whose payment the lender sets again every `cycle` months from the fixing `readBefore` days
 * before the due date, and what it owes after the last of them.
 */
function annuity(loan: { balanceCents: number; marginBp: number; left: number; cycle: 3 | 6; first: string; readBefore: number }, count: number) {
  const path = fixings[loan.cycle === 3 ? "euribor_3" : "euribor_6"]!;
  const fixingOn = (day: string) => path.filter(([from]) => from <= day).at(-1)![1];
  let balance = loan.balanceCents;
  let payment = 0;
  let monthly = 0;
  const rows = [];
  for (let k = 0; k < count; k++) {
    const date = addMonthsToDate(loan.first, k);
    if (k % loan.cycle === 0) {
      monthly = (fixingOn(addDays(date, -loan.readBefore)) / 100_000 + loan.marginBp / 10_000) / 12;
      payment = Math.round((balance * monthly) / (1 - (1 + monthly) ** -(loan.left - k)));
    }
    balance = Math.round(balance * (1 + monthly)) - payment;
    rows.push({ date, cents: payment });
  }
  return { rows, balanceCents: balance };
}

describe("the range a loan may owe", () => {
  it("holds the balance of a loan on the 3 month euribor after four reviews", () => {
    const { rows, balanceCents } = annuity({ balanceCents: 14_500_000, marginBp: 95, left: 264, cycle: 3, first: "2025-01-16", readBefore: 20 }, 14);
    const estimate = estimateLoanBalance(rows, fixings)!;
    expect(estimate.lowCents).toBeLessThanOrEqual(balanceCents);
    expect(estimate.highCents).toBeGreaterThanOrEqual(balanceCents);
    expect(estimate.highCents).toBeLessThanOrEqual(estimate.lowCents * 1.5 + 100_000);
  });
  it("holds the balance of a smaller loan on the 6 month euribor, read on the due date", () => {
    const { rows, balanceCents } = annuity({ balanceCents: 3_800_000, marginBp: 180, left: 120, cycle: 6, first: "2024-03-05", readBefore: 0 }, 26);
    const estimate = estimateLoanBalance(rows, fixings)!;
    expect(estimate.lowCents).toBeLessThanOrEqual(balanceCents);
    expect(estimate.highCents).toBeGreaterThanOrEqual(balanceCents);
  });
  it("reads the reviews after a change of the loan's terms and an extra payment before it", () => {
    const before = [...Array.from({ length: 6 }, (_, k) => ({ date: addMonthsToDate("2024-04-16", k), cents: k === 3 ? 71_200 : 51_200 })), { date: "2024-10-16", cents: 33_000 }, { date: "2024-11-16", cents: 47_000 }];
    const { rows, balanceCents } = annuity({ balanceCents: 9_200_000, marginBp: 110, left: 240, cycle: 3, first: "2024-12-16", readBefore: 14 }, 13);
    const estimate = estimateLoanBalance([...before, ...rows], fixings)!;
    expect(estimate.lowCents).toBeLessThanOrEqual(balanceCents);
    expect(estimate.highCents).toBeGreaterThanOrEqual(balanceCents);
  });
  it("says nothing of two reviews, of a payment that never steps, without fixings and of payments the fixings do not explain", () => {
    const loan = { balanceCents: 14_500_000, marginBp: 95, left: 264, cycle: 3, first: "2025-01-16", readBefore: 20 } as const;
    expect(estimateLoanBalance(annuity(loan, 8).rows, fixings)).toBeNull();
    expect(estimateLoanBalance(Array.from({ length: 20 }, (_, k) => ({ date: addMonthsToDate("2025-01-16", k), cents: 80_000 })), fixings)).toBeNull();
    expect(estimateLoanBalance(annuity(loan, 14).rows, undefined)).toBeNull();
    expect(estimateLoanBalance(annuity(loan, 14).rows, {})).toBeNull();
    const cents = [80_000, 91_000, 70_000, 99_000, 64_000];
    expect(estimateLoanBalance(Array.from({ length: 14 }, (_, k) => ({ date: addMonthsToDate("2025-01-16", k), cents: cents[Math.floor((k + 1) / 3)]! })), fixings)).toBeNull();
  });
});
