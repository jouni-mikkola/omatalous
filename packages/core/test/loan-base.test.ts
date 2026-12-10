/**
 * The base instalment of a lender's payments (`baseInstalment`): the sum that repeats, and what a month paid on top.
 * Made-up payments only.
 */
import { describe, expect, it } from "vitest";
import { addMonths } from "../src/dates.ts";
import { baseInstalment, type PaidRow } from "../src/loan-base.ts";

/** One month's payments in euros, the months running from March 2026. */
const paid = (...months: (number | number[])[]): PaidRow[] =>
  months.flatMap((sums, i) => [sums].flat().map((euros, j) => ({ date: `${addMonths("2026-03", i)}-${String(10 + j).padStart(2, "0")}`, cents: Math.round(euros * 100) })));

describe("the base instalment", () => {
  it("a base of 400 with months of 7 300 and 2 500: the base stays 400 and the rest of each month is extra", () => {
    const r = baseInstalment(paid(400, 400, 400, 7300, 400, 2500, 450, 450, 400));
    expect(r.cents).toBe(40_000);
    expect(r.months.map((m) => [m.baseCents / 100, m.extraCents / 100])).toEqual([[400, 0], [400, 0], [400, 0], [400, 6900], [400, 0], [400, 2100], [400, 50], [400, 50], [400, 0]]);
    // every month's parts are what the month paid
    expect(r.months.reduce((sum, m) => sum + m.baseCents + m.extraCents, 0)).toBe(1_270_000);
  });

  it("a payment the rate moves is one base, told as it is paid now; a month below it is all base", () => {
    const r = baseInstalment(paid(848.84, 848.84, 1048.84, 848.84, 538, 812.95, 843.64, 843.64, 861.41));
    expect(r.cents).toBe(86_141);
    expect(r.months[2]).toMatchObject({ baseCents: 84_884, extraCents: 20_000 });
    expect(r.months[4]).toMatchObject({ baseCents: 53_800, extraCents: 0 });
    expect(r.months[8]).toMatchObject({ baseCents: 86_141, extraCents: 0 });
  });

  it("a second row in a month is extra beside the base", () => {
    const r = baseInstalment(paid(46, [46, 82.29], 46, [77, 46]));
    expect(r.cents).toBe(4_600);
    expect(r.months.map((m) => m.extraCents)).toEqual([0, 8_229, 0, 7_700]);
  });

  it("a payment that drifts with the rate stays one base however far it has moved", () => {
    // 770 to 861 is more than the band in all, and each step is inside it
    expect(baseInstalment(paid(770, 793.78, 793.78, 812.95, 812.95, 843.64, 843.64, 861.41)).cents).toBe(86_141);
  });

  it("a sum that stopped is no base today, yet its months are split by it; sums that never repeat split nothing", () => {
    const stopped = baseInstalment(paid(215.8, 215.8, 215.8, 1259.4, 74.83, 74.83));
    expect(stopped.cents).toBeNull();
    expect(stopped.months.map((m) => m.extraCents)).toEqual([0, 0, 0, 104_360, 0, 0]);
    const never = baseInstalment(paid(392, 2620, [2605, 300], 1600, 90, 821));
    expect(never.cents).toBeNull();
    expect(never.months.every((m) => m.extraCents === 0)).toBe(true);
    expect(baseInstalment(paid(400, 400)).cents).toBeNull();
  });
});
