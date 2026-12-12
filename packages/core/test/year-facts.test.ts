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
    expect(f.largest.length).toBeGreaterThan(0);
  });

  it("leaves payments to private persons out of the payees and purchases", () => {
    const person = [-52_000, -48_000].map((amountCents, i) => tx({ bookingDate: `2026-0${i + 3}-05`, amountCents, category: "p2p", merchant: "Esimerkki Henkilö" }));
    const withPerson = buildReports({ ctx: createContext([...dataset(), ...person], [checking], "2026-10-09"), range, balances: [] }, ["yearFacts"]).yearFacts;
    expect(withPerson.peopleCents).toBe(f.peopleCents + 100_000);
    expect(withPerson.consumptionCents).toBe(f.consumptionCents + 100_000);
    expect(withPerson.largest.some((p) => p.merchant === "Esimerkki Henkilö")).toBe(false);
  });

  it("names at most five purchases, the biggest first, and adds the monthly prices up", () => {
    expect(f.largest.length).toBeLessThanOrEqual(5);
    expect(f.largest.map((p) => p.cents)).toEqual(f.largest.map((p) => p.cents).sort((a, b) => b - a));
    expect(f.monthlyNowCents).toBe(f.monthly.reduce((sum, m) => sum + m.now.cents, 0));
  });
});
