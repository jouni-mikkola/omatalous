import { describe, expect, it } from "vitest";
import { createContext, spendTotals } from "../src/analysis/context.ts";
import { toDayRange } from "../src/analysis/period.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { tx } from "./helpers.ts";
import { dataset } from "./report-dataset.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };

describe("yearFacts", () => {
  const ctx = createContext(dataset(), [checking], "2026-10-09");
  const range = { from: "2026-01-01", to: "2026-09-30" };
  const f = buildReports({ ctx, range, balances: [] }, ["yearFacts"]).yearFacts;

  it("adds the payees up to the consumption of the range, as Kulutus says it", () => {
    expect(f.consumptionCents).toBe(spendTotals(ctx, toDayRange(range)).consumptionCents);
    expect(f.payeeCount).toBeGreaterThan(0);
  });

  it("leaves payments to private persons out of the payees and purchases", () => {
    const person = [-52_000, -48_000].map((amountCents, i) => tx({ bookingDate: `2026-0${i + 3}-05`, amountCents, category: "p2p", merchant: "Esimerkki Henkilö" }));
    const withPerson = buildReports({ ctx: createContext([...dataset(), ...person], [checking], "2026-10-09"), range, balances: [] }, ["yearFacts"]).yearFacts;
    expect(withPerson.peopleCents).toBe(f.peopleCents + 100_000);
    expect(withPerson.consumptionCents).toBe(f.consumptionCents + 100_000);
    expect(withPerson.payeeCount).toBe(f.payeeCount);
    expect([...withPerson.topPayees, ...withPerson.largest.map((p) => ({ name: p.merchant }))].some((p) => p.name === "Esimerkki Henkilö")).toBe(false);
  });

  it("names at most five payees and purchases, the biggest first, and adds the monthly prices up", () => {
    expect(f.topPayees.length).toBeLessThanOrEqual(5);
    expect(f.topPayees.map((p) => p.count)).toEqual(f.topPayees.map((p) => p.count).sort((a, b) => b - a));
    expect(f.largest.map((p) => p.cents)).toEqual(f.largest.map((p) => p.cents).sort((a, b) => b - a));
    expect(f.monthlyNowCents).toBe(f.monthly.reduce((sum, m) => sum + m.now.cents, 0));
  });

  it("gives each day that spent a tint, no more days than the span has, and the days the span covers", () => {
    expect(f.days.length).toBeGreaterThan(0);
    expect(f.days.every((d) => d.cents > 0 && d.level >= 1 && d.level <= 4 && d.date >= range.from && d.date <= range.to)).toBe(true);
    expect(f.coveredDays).toBeGreaterThanOrEqual(f.days.length);
    expect(f.coveredDays).toBeLessThanOrEqual(273);
  });
});
