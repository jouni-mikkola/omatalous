import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { dataset } from "./report-dataset.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };

describe("figure parts", () => {
  const ctx = createContext(dataset(), [checking], "2026-10-09");
  const r = buildReports({ ctx, range: { from: "2026-01-01", to: "2026-09-30" }, balances: [] });

  it("the parts add up to each Menot figure, and the usual month is made of the same months", () => {
    const { cashflowSpend: cash, categorySpend: c } = r.figureParts;
    expect(cash).not.toBeNull();
    expect(cash!.months.reduce((sum, m) => sum + m.cents, 0)).toBe(cash!.cents);
    expect(cash!.cents).toBe(r.cashflowMonths.completeTotals!.spendCents);
    expect(cash!.usual!.cents).toBe(r.cashflowMonths.usualSpendCents);
    expect(Math.round((cash!.cents - cash!.usual!.largePurchasesCents) / cash!.usual!.months)).toBe(cash!.usual!.cents);
    expect(c.cents).toBe(r.categories.totalCents);
    expect(c.completeMonthsCents).toBe(cash!.cents);
    // the months left out are in no figure: the categories' figure is the complete months and the debt paid from savings
    expect(c.partialInFigure).toBe(false);
    expect(c.completeMonthsCents + c.fromSavingsCents + c.otherCents).toBe(c.cents);
    expect(c.completeMonths + c.partialMonths.length).toBeLessThanOrEqual(c.monthsInRange);
  });

  it("a range to today names the running month beside the figures and counts none of it, and no row is left to the remainder", () => {
    const today = buildReports({ ctx, range: { from: "2026-01-01", to: "2026-10-09" }, balances: [] });
    const { categorySpend: c } = today.figureParts;
    expect(c.partialMonths.map((m) => m.month)).toEqual(["2026-10"]);
    expect(c.monthsInRange).toBe(10);
    expect(c.otherCents).toBe(0);
    // the window is the nine complete months, the same as the range that ends with September
    expect(c.cents).toBe(r.figureParts.categorySpend.cents);
    expect(today.categories.totalCents).toBe(r.categories.totalCents);
    expect(today.spendingMonths.window.left).toEqual([{ month: "2026-10", running: true }]);
    expect(today.spendingMonths.window.runningCents).toBe(c.partialMonths[0]!.cents + (today.spendingMonths.fromSavings[9] ?? 0));
  });
});
