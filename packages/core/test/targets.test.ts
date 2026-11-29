/** A category target stands beside the month so far and the usual to the same day, and changes no figure (ADR 0033). */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { expectedFor } from "../src/analysis/expected.ts";
import { targetsToDay } from "../src/analysis/targets.ts";
import { targetsReport } from "../src/reports/targets.ts";
import { NO_INPUTS } from "../src/types.ts";
import { usualToDay } from "../src/analysis/usual.ts";
import { addMonths, dateIn } from "../src/dates.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };

function household(): Transaction[] {
  const out: Transaction[] = [];
  const spend = (m: string, day: number, cents: number, category: string) => out.push(tx({ bookingDate: dateIn(m, day), amountCents: -cents, merchant: "Kauppa Esimerkki", category }));
  for (let m = "2025-11", i = 0; i < 12; m = addMonths(m, 1), i++) {
    spend(m, 3, 10_000, "groceries");
    spend(m, 8, 10_000, "groceries");
    spend(m, 5, 6_000, "transport");
    out.push(tx({ bookingDate: dateIn(m, 25), amountCents: 300_000, merchant: "Esimerkki Oy", category: "salary" }));
  }
  spend("2026-11", 3, 18_000, "groceries");
  spend("2026-11", 8, 15_000, "groceries");
  return out;
}

describe("targets beside the month so far", () => {
  const ctx = createContext(household(), [checking], "2026-11-09");
  const expected = expectedFor(ctx, "2026-11")!;
  const usual = usualToDay(ctx, expected, 9);

  it("tells how far a category is over its target, to the same day, and 0 where it is under", () => {
    const list = targetsToDay(usual, [
      { category: "transport", monthlyCents: 10_000 },
      { category: "groceries", monthlyCents: 30_000 },
    ]);
    expect(list).toEqual([
      { category: "groceries", targetCents: 30_000, spentCents: 33_000, usualCents: 20_000, overCents: 3_000 },
      { category: "transport", targetCents: 10_000, spentCents: 0, usualCents: 6_000, overCents: 0 },
    ]);
  });

  it("reports the running month's targets beside the month so far, and nothing without a target", () => {
    const targets = [{ category: "groceries", monthlyCents: 30_000 }];
    expect(targetsReport(ctx, { ...NO_INPUTS, targets })).toEqual({ month: "2026-11", day: 9, targets, figures: targetsToDay(usual, targets) });
    expect(targetsReport(ctx, NO_INPUTS)).toEqual({ month: "2026-11", day: 9, targets: [], figures: null });
  });

  it("counts a category with no rows at 0 and leaves the usual figures as they are", () => {
    const before = JSON.stringify(usual);
    expect(targetsToDay(usual, [{ category: "restaurants", monthlyCents: 5_000 }])).toEqual([{ category: "restaurants", targetCents: 5_000, spentCents: 0, usualCents: 0, overCents: 0 }]);
    expect(JSON.stringify(usualToDay(ctx, expected, 9))).toBe(before);
  });
});
