import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { addMonths, monthEnd } from "../src/dates.ts";
import { buildOverview } from "../src/overview.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { dataset, monthlyOn } from "./report-dataset.ts";

// test helpers put every transaction on account "acc-1"
const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };

describe("Tulot ja menot report", () => {
  it("over the last twelve months it is the front page's bars, and over the twelve before the running month its usual month", () => {
    const ctx = createContext(dataset(), [checking], "2026-10-09");
    const month = ctx.today.slice(0, 7);
    const range = { from: `${addMonths(month, -11)}-01`, to: ctx.today };
    const overview = buildOverview(ctx);
    expect(buildReports({ ctx, range, balances: [] }, ["cashflowMonths"]).cashflowMonths.months).toEqual(overview.months);
    const closed = buildReports({ ctx, range: { from: `${addMonths(month, -12)}-01`, to: monthEnd(addMonths(month, -1)) }, balances: [] }, ["cashflowMonths"]).cashflowMonths;
    expect(closed.usualSpendCents).toEqual(overview.usualSpendCents);
    expect(closed.completeTotals).toEqual(overview.completeTotals);
  });

  it("over a past year it has twelve complete months and none running", () => {
    const rows = [
      ...monthlyOn("2025-01", 25, 25, () => 300000, { category: "salary", merchant: "Acme Oy" }),
      ...monthlyOn("2025-01", 2, 25, () => -105000, { category: "housing", merchant: "Sato Oyj" }),
      ...monthlyOn("2025-01", 10, 25, () => -40000, { category: "groceries", merchant: "K-Market" }),
    ];
    const ctx = createContext(rows, [checking], "2027-02-10");
    const pastYear = buildReports({ ctx, range: { from: "2026-01-01", to: "2026-12-31" }, balances: [] }, ["cashflowMonths"]).cashflowMonths;
    expect(pastYear.months.map((m) => m.month)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
    expect(pastYear.months.every((m) => m.complete)).toBe(true);
    expect(pastYear.completeTotals?.months).toBe(12);
  });

  it("the trend sets the last three complete months against all of them, and none under six", () => {
    // spending 100 000 for nine months, then 70 000: the recent mean is 70 000 and the base the mean of the eleven complete months (the first starts mid-month)
    const rows = [
      ...monthlyOn("2025-01", 25, 12, () => 300000, { category: "salary", merchant: "Acme Oy" }),
      ...monthlyOn("2025-01", 10, 12, (i) => (i < 9 ? -100000 : -70000), { category: "groceries", merchant: "K-Market" }),
    ];
    const ctx = createContext(rows, [checking], "2026-02-10");
    const trendOver = (from: string, to: string) => buildReports({ ctx, range: { from, to }, balances: [] }, ["cashflowMonths"]).cashflowMonths.trend;
    expect(trendOver("2025-01-01", "2025-12-31")).toEqual({ recentMonths: ["2025-10", "2025-11", "2025-12"], recentAverageCents: 70000, baseMonths: 11, baseAverageCents: 91818, diffCents: -21818 });
    expect(trendOver("2025-08-01", "2025-12-31")).toBeNull();
  });
});
