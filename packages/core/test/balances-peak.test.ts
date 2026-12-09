/**
 * Saldot: the highest balance the answer names is a day of the line the chart draws. The line adds the accounts that
 * hold money, so a card known only from a late day leaves none of its early days unknown.
 */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { dayNumber, fromDayNumber } from "../src/dates.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account } from "../src/types.ts";
import { dataset } from "./report-dataset.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const card: Account = { id: "acc-6", name: "Myöhäinen kortti", iban: null, currency: "EUR", type: "credit_card" };
const today = "2026-10-09";
const main = { id: "acc-1", name: "Käyttötili", type: "checking" as const, balanceCents: 123_456, ownerName: null, balanceAt: null };
const lateCard = { id: "acc-6", name: "Myöhäinen kortti", type: "credit_card" as const, balanceCents: -500_000, ownerName: null, balanceAt: null };

describe("Saldot: the peak and the line of the chart", () => {
  const range = { from: "2026-01-01", to: today };
  const ctx = createContext(dataset(), [checking, card], today);
  const r = buildReports({ ctx, range, balances: [main, lateCard] }, ["balances"]).balances;
  const known = r.daily.cents.flatMap((cents, i) => (cents === null ? [] : [{ cents, day: fromDayNumber(dayNumber(r.daily.from) + i) }]));

  it("has no card in it: the line starts with the first month the total is known and ends on the total", () => {
    expect(known.length).toBeGreaterThan(0);
    const firstTotal = r.total.findIndex((c) => c !== null);
    expect(known[0]!.day.slice(0, 7) <= r.months[firstTotal]!).toBe(true);
    expect(r.daily.cents.at(-1)).toBe(123_456);
    expect(r.total.at(-1)).toBe(123_456);
  });

  it("is the first day of the highest value of the chart's line, with that value", () => {
    const highest = Math.max(...known.map((k) => k.cents));
    expect(r.peak).toEqual({ day: known.find((k) => k.cents === highest)!.day, cents: highest });
  });

  it("is null when the line has no known day", () => {
    const none = buildReports({ ctx, range, balances: [] }, ["balances"]).balances;
    expect(none.peak).toBeNull();
  });
});
