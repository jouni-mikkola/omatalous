import { describe, expect, it } from "vitest";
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
    expect(merchantMonthly(basis, "Lender", 120000, 8, 20000).monthlyCents).toBe(10000);
    expect(merchantMonthly(basis, "Lender", 120000, 8, 0).monthlyCents).toBeNull();
  });

  it("is not told for a payee paid in fewer than two thirds of the months, however heavy one of them was", () => {
    expect(merchantMonthly(basis, "Shop", 120000, 7, 46000).monthlyCents).toBeNull();
    expect(merchantMonthly(basis, "Shop", 120000, 8, 46000).monthlyCents).toBe(10000);
    expect(merchantMonthly(basis, "Shop", 120000, 5, 46000).monthlyCents).toBeNull();
    expect(merchantMonthly(basis, "Shop", 120000, 3, 37100).monthlyCents).toBeNull();
  });
});
