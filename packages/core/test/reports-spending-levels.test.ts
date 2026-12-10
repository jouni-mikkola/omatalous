/**
 * The levels of Menot kategorioittain: a category's gap to its level, and the two usual figures, on the same made-up household as reports.test.ts.
 */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { gateFor } from "../src/analysis/usual.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { tx } from "./helpers.ts";
import { dataset } from "./report-dataset.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const today = "2026-10-09";

describe("reports: spending levels", () => {
  const ctx = createContext(dataset(), [checking], today);
  const range = { from: "2026-01-01", to: "2026-09-30" };
  const r = buildReports({ ctx, range, balances: [] });

  it("a category's newest month is off its level when the gap passes the gate", () => {
    const s = r.spendingMonths;
    for (const c of s.categories) expect(c.lastOff).toBe(Math.abs(c.lastDiffCents!) >= gateFor(c.typicalCents!));
  });

  it("a category's payees of each month add up to its month, and the outlines of the categories are no more than the month's", () => {
    const s = r.spendingMonths;
    s.previousTotals.forEach((v, i) => v !== null && expect(s.categories.reduce((sum, c) => sum + (c.previous[i] ?? 0), 0)).toBeLessThanOrEqual(v));
    for (const c of s.categories) s.months.forEach((_, i) => expect(c.monthPayees[i]!.reduce((sum, p) => sum + p.cents, 0) + c.otherMonthCents[i]!).toBe(c.values[i]));
  });
});

describe("reports: the two usual figures of Menot kategorioittain", () => {
  const savings: Account = { id: "acc-2", name: "Säästötili", iban: null, currency: "EUR", type: "savings" };
  const MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
  const GROCERIES = 30_000;
  const INSTALMENT = 40_000;
  // every month pays a loan instalment from the savings account: a category level, but no part of the month's Menot
  const rows = MONTHS.flatMap((month) => [
    tx({ bookingDate: `${month}-05`, amountCents: 300_000, merchant: "Acme Oy", category: "salary" }),
    tx({ bookingDate: `${month}-02`, amountCents: -20_000, merchant: "Prisma", category: "groceries" }),
    tx({ bookingDate: `${month}-10`, amountCents: -10_000, merchant: "Prisma", category: "groceries" }),
    tx({ bookingDate: `${month}-06`, amountCents: -50_000, merchant: "Oma siirto", category: "transfer", isTransfer: true }),
    tx({ bookingDate: `${month}-06`, amountCents: 50_000, accountId: "acc-2", merchant: "Oma siirto", category: "transfer", isTransfer: true }),
    tx({ bookingDate: `${month}-09`, amountCents: -INSTALMENT, accountId: "acc-2", merchant: "Esimerkkipankki Oyj", category: "mortgage" }),
  ]);
  const s = buildReports({ ctx: createContext(rows, [checking, savings], today), range: { from: "2026-04-01", to: today }, balances: [] }, ["spendingMonths"]).spendingMonths;

  it("the usual month (Menot) leaves out a debt paid from savings, which the categories' levels hold", () => {
    const levels = s.categories.reduce((sum, c) => sum + (c.typicalCents ?? 0), 0);
    expect(levels).toBe(GROCERIES + INSTALMENT);
    expect(s.typicalFlowCents).toBe(GROCERIES);
  });
});
