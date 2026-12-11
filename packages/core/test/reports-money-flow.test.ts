import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { totalsOf } from "../src/analysis/flows.ts";
import { inDays } from "../src/analysis/context.ts";
import { toDayRange } from "../src/analysis/period.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { dataset, monthlyOn } from "./report-dataset.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };

const flowOf = (ctx: ReturnType<typeof createContext>, range: { from: string; to: string }) => buildReports({ ctx, range, balances: [] }, ["moneyFlow"]).moneyFlow;

describe("Tulot ja menot: where the money came from and went", () => {
  it("both sides are equal on the demo-like household, over several ranges", () => {
    const ctx = createContext(dataset(), [checking], "2026-10-09");
    for (const range of [
      { from: "2026-01-01", to: "2026-09-30" },
      { from: "2026-09-01", to: "2026-09-30" },
      { from: "2025-10-01", to: "2026-10-09" },
    ]) {
      const f = flowOf(ctx, range);
      expect(f.sources.reduce((s, b) => s + b.cents, 0)).toBe(f.totalCents);
      expect(f.uses.reduce((s, b) => s + b.cents, 0)).toBe(f.totalCents);
      expect([...f.sources, ...f.uses].every((b) => b.cents > 0)).toBe(true);
      expect(f.monthCount).toBeGreaterThan(0);
      // Menot of Vuosi are the consumption and debt bands and the debt paid from savings, which the bands leave out
      expect(f.spentCents - f.fromSavingsCents).toBe(f.uses.filter((b) => (b.kind === "spending" || b.kind === "debt") && b.id !== "repaid").reduce((s, b) => s + b.cents, 0));
      expect(f.months.reduce((s, m) => s + m.spentCents, 0)).toBe(f.spentCents);
      const sum = (groups: { cents: number }[]) => groups.reduce((s, g) => s + g.cents, 0);
      expect(sum(f.unsplitBy)).toBe(f.uses.find((b) => b.id === "unsplit")?.cents ?? 0);
      for (const m of f.months) expect(sum(m.unsplitBy)).toBe(m.uses.find((b) => b.id === "unsplit")?.cents ?? 0);
    }
  });

  it("a refund larger than all the spending is carried down the bands and the rest stands as a source, so the sides stay equal", () => {
    const rows = [
      ...monthlyOn("2026-01", 25, 3, () => 300000, { category: "salary", merchant: "Acme Oy" }),
      ...monthlyOn("2026-01", 2, 3, () => -80000, { category: "housing", merchant: "Sato Oyj" }),
      ...monthlyOn("2026-01", 10, 3, () => -40000, { category: "groceries", merchant: "K-Market" }),
      // bought before the range and returned in it: the month holds the refund alone
      tx({ bookingDate: "2025-11-12", amountCents: -1500000, category: "shopping", merchant: "Verkkokauppa" }),
      tx({ bookingDate: "2026-03-12", amountCents: 1500000, category: "shopping", merchant: "Verkkokauppa" }),
    ];
    const ctx = createContext(rows, [checking], "2026-04-15");
    const f = flowOf(ctx, { from: "2026-01-01", to: "2026-03-31" });
    const total = (bands: { cents: number }[]) => bands.reduce((s, b) => s + b.cents, 0);
    expect(f.sources.find((b) => b.id === "refunds")?.cents).toBe(1140000);
    expect(f.uses.filter((b) => b.kind === "spending")).toEqual([]);
    expect(total(f.sources)).toBe(total(f.uses));
    expect(total(f.uses)).toBe(f.totalCents);
    expect([...f.sources, ...f.uses].every((b) => b.cents > 0)).toBe(true);
  });

  it("counts only the complete months, as the tiles do", () => {
    const ctx = createContext(dataset(), [checking], "2026-10-09");
    const running = flowOf(ctx, { from: "2026-10-01", to: "2026-10-09" });
    expect(running).toEqual({ sources: [], uses: [], totalCents: 0, unsplitBy: [], monthCount: 0, creditCoverCents: 0, months: [], spentCents: 0, fromSavingsCents: 0 });
  });

  it("a period that took more than its income is paid for by the credit and savings drawn, and stays equal", () => {
    const rows = [
      ...monthlyOn("2026-01", 25, 3, () => 300000, { category: "salary", merchant: "Acme Oy" }),
      ...monthlyOn("2026-01", 2, 3, () => -150000, { category: "housing", merchant: "Sato Oyj" }),
      ...monthlyOn("2026-01", 10, 3, () => -200000, { category: "groceries", merchant: "K-Market" }),
      tx({ bookingDate: "2026-02-12", amountCents: 80000, category: "credit_draw", merchant: "Lainanostaja" }),
      tx({ bookingDate: "2026-03-12", amountCents: 50000, category: "investments", merchant: "Nordnet" }),
    ];
    const ctx = createContext(rows, [checking], "2026-04-15");
    const range = { from: "2026-01-01", to: "2026-03-31" };
    const f = flowOf(ctx, range);
    const totals = totalsOf(inDays(ctx, toDayRange(range)).map((x) => x.flows));
    const source = (id: string) => f.sources.find((b) => b.id === id)?.cents ?? 0;
    expect(source("credit")).toBe(80000);
    expect(f.monthCount).toBe(3);
    expect(f.creditCoverCents).toBeLessThanOrEqual(80000);
    expect(source("savings")).toBe(50000);
    expect(source("earned")).toBe(totals.incomeCents);
    for (const m of f.months) {
      expect(m.sources.reduce((s, b) => s + b.cents, 0)).toBe(m.totalCents);
      expect(m.uses.reduce((s, b) => s + b.cents, 0)).toBe(m.totalCents);
    }
    expect(f.uses.find((b) => b.id === "category:housing")?.cents).toBe(450000);
    expect(f.sources.reduce((s, b) => s + b.cents, 0)).toBe(f.uses.reduce((s, b) => s + b.cents, 0));
    // the consumption bands are the period's consumption, whole
    expect(f.uses.filter((b) => b.kind === "spending").reduce((s, b) => s + b.cents, 0)).toBe(totals.consumptionCents);
  });

  it("gives each complete month its own two equal lists, the month of a credit draw holding the credit", () => {
    const rows = [
      ...monthlyOn("2026-01", 25, 3, () => 300000, { category: "salary", merchant: "Acme Oy" }),
      ...monthlyOn("2026-01", 2, 3, () => -150000, { category: "housing", merchant: "Sato Oyj" }),
      ...monthlyOn("2026-01", 10, 3, () => -200000, { category: "groceries", merchant: "K-Market" }),
      tx({ bookingDate: "2026-02-12", amountCents: 80000, category: "credit_draw", merchant: "Lainanostaja" }),
    ];
    const f = flowOf(createContext(rows, [checking], "2026-04-15"), { from: "2026-01-01", to: "2026-03-31" });
    expect(f.months.map((m) => m.month)).toEqual(["2026-01", "2026-02", "2026-03"]);
    const total = (bands: { cents: number }[]) => bands.reduce((s, b) => s + b.cents, 0);
    for (const m of f.months) {
      expect(total(m.sources)).toBe(m.totalCents);
      expect(total(m.uses)).toBe(m.totalCents);
      expect([...m.sources, ...m.uses].every((b) => b.cents > 0)).toBe(true);
    }
    expect(f.months.map((m) => m.creditCents)).toEqual([0, 80000, 0]);
    expect(f.months.map((m) => m.sources.find((b) => b.id === "credit")?.cents ?? 0)).toEqual([0, 80000, 0]);
  });
});
