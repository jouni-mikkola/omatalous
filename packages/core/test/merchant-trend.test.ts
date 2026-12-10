import { describe, expect, it } from "vitest";
import { monthlyRun } from "../src/analysis/merchant.ts";
import { merchantMonthly, sixMonthChange } from "../src/commitments.ts";

describe("sixMonthChange: the merchant's last six months against the six before", () => {
  it("is the difference of the two halves in cents", () => {
    expect(sixMonthChange([0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 3500])).toBe(2500);
    expect(sixMonthChange([2000, 0, 0, 0, 0, 0, 0, 0, 0, 500, 0, 0])).toBe(-1500);
  });

  it("is nothing for a merchant with no spending or a change under a euro", () => {
    expect(sixMonthChange(Array(12).fill(0))).toBeNull();
    expect(sixMonthChange([0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 1050])).toBeNull();
  });

  it("is nothing for a single purchase", () => {
    expect(sixMonthChange([0, 0, 0, 0, 0, 0, 0, 0, 1329900, 0, 0, 0])).toBeNull();
  });
});

describe("merchantMonthly: a payee that has stopped has no cost per month", () => {
  const basis = { months: Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`), series: new Map() };
  it("is told for a payee paid in the newest months and not for one with nothing in the last two", () => {
    expect(merchantMonthly(basis, "Lender", 120000, 6, 20000).monthlyCents).toBe(10000);
    expect(merchantMonthly(basis, "Lender", 120000, 6, 0).monthlyCents).toBeNull();
  });
});

describe("monthlyRun: a payee paid once a month and its prices", () => {
  const rows = [
    { date: "2026-09-03", cents: 2990 },
    { date: "2026-10-03", cents: 2990 },
    { date: "2026-11-03", cents: 3490 },
    { date: "2026-12-03", cents: 3490 },
  ];
  it("has a step where the price changed", () => {
    expect(monthlyRun(rows, "2026-12-08")).toEqual({
      months: 4,
      steps: [
        { date: "2026-09-03", cents: 2990 },
        { date: "2026-11-03", cents: 3490 },
      ],
    });
  });

  it("is none for a payee that stopped, paid twice in a month or paid in under three months in a row", () => {
    expect(monthlyRun(rows.slice(0, 2), "2026-12-08")).toBeNull();
    expect(monthlyRun([...rows, { date: "2026-12-20", cents: 500 }], "2026-12-28")).toBeNull();
    expect(monthlyRun([rows[0]!, rows[3]!], "2026-12-08")).toBeNull();
  });
});
