import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { dataset } from "./report-dataset.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const today = "2026-10-09";

describe("report window", () => {
  const ctx = createContext(dataset(), [checking], today);
  const range = { from: "2026-01-01", to: "2026-09-30" };

  it("Menot and Tulot of Raportit count one window, the complete months of the period; the running month stands beside it", () => {
    // the second range holds the running month, so one month is partial
    for (const to of [range.to, today]) {
      const w = buildReports({ ctx, range: { from: range.from, to }, balances: [] }, ["cashflowMonths", "income", "figureParts", "categories", "moneyFlow", "spendingMonths"]);
      const name = `to ${to}`;
      const tiles = w.cashflowMonths.completeTotals!;
      const complete = new Set(w.cashflowMonths.months.filter((m) => m.complete).map((m) => m.month));
      // the Tulot tile is the income report's months, the complete ones of Tulot ja menot
      expect(tiles.incomeCents, name).toBe(w.income.months.filter((m) => complete.has(m.month)).reduce((s, m) => s + (m.totalCents ?? 0), 0));
      // and the income side of Rahan lähteet ja käyttö
      expect(tiles.incomeCents, name).toBe(w.moneyFlow.sources.filter((b) => b.id === "earned" || b.id === "other_income").reduce((s, b) => s + b.cents, 0));
      // the window is the months the picture of sources and uses covers, and the totals of the categories and of their months are over them
      expect(w.spendingMonths.window.months, name).toEqual(w.moneyFlow.months.map((m) => m.month));
      expect(w.spendingMonths.totalCents, name).toBe(w.categories.totalCents);
      // the Menot tile is the complete part of the panel; Kaikki menot of Menot kategorioittain is that and the debt paid from savings
      const parts = w.figureParts;
      expect(tiles.spendCents, name).toBe(parts.cashflowSpend!.cents);
      expect(parts.categorySpend.cents, name).toBe(w.categories.totalCents);
      expect(parts.categorySpend.completeMonthsCents, name).toBe(tiles.spendCents);
      expect(parts.categorySpend.otherCents, name).toBe(0);
      expect(w.categories.totalCents, name).toBe(tiles.spendCents + parts.categorySpend.fromSavingsCents);
      // the months left out are named, and the one that has not ended is shown as its own figure, in no total
      expect(w.spendingMonths.window.left.map((m) => m.month), name).toEqual(to === today ? ["2026-10"] : []);
      expect(w.spendingMonths.window.runningCents !== null, name).toBe(to === today);
    }
  });
});
