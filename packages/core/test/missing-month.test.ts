/**
 * A month the bank or the file missed is no month at 0 €. When an account in daily use has no row at all in one month
 * between rows before and after it, that month is not complete: the averages and the usual level leave it out. A card
 * used now and then, a small account and an account left unused for a while have quiet months that are real.
 * Made-up sums only.
 */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { planOf } from "../src/analysis/change-plan.ts";
import { cardsJoinedOnly, completeMonthsBefore, isCompleteMonth } from "../src/analysis/usual.ts";
import { monthIndex } from "../src/dates.ts";
import { fullMonths } from "../src/reports/shared.ts";
import { categoryReport } from "../src/reports/categories.ts";
import type { Account, Transaction } from "../src/types.ts";
import { series } from "./helpers.ts";

const today = "2026-10-16";
const A: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const B: Account = { id: "acc-2", name: "Toinen tili", iban: null, currency: "EUR", type: "checking" };
const C: Account = { id: "card-1", name: "Luottokortti", iban: null, currency: "EUR", type: "credit_card" };

/** Groceries every third day on the account from `from` to today, 10 euros each. */
const filler = (accountId: string, from: string, cents = 1000): Transaction[] =>
  series(from, 3, Math.floor((Date.parse(today) - Date.parse(from)) / 864e5 / 3) + 1, -cents, { accountId, merchant: "K-Market", category: "groceries", categorySource: "rule" });

const without = (rows: Transaction[], ...months: string[]) => rows.filter((t) => !months.some((m) => t.bookingDate.startsWith(m)));

describe("a month with no row on an account in daily use", () => {
  it("is not complete, for the household or for that account", () => {
    const ctx = createContext(without(filler("acc-1", "2025-11-01"), "2026-07"), [A], today);
    expect(isCompleteMonth(ctx, "2026-07")).toBe(false);
    expect(isCompleteMonth(ctx, "2026-07", ["acc-1"])).toBe(false);
    expect(isCompleteMonth(ctx, "2026-06")).toBe(true);
    // the usual level is read from the whole months on both sides of it, for the household and for the account
    const around = ["2026-03", "2026-04", "2026-05", "2026-06", "2026-08", "2026-09"];
    expect(completeMonthsBefore(ctx, "2026-10")).toEqual(around);
    expect(completeMonthsBefore(ctx, "2026-10", 6, ["acc-1"])).toEqual(around);
  });

  it("is left out of the monthly average of the spending report", () => {
    const ctx = createContext(without(filler("acc-1", "2025-11-01"), "2026-07"), [A], today);
    const report = categoryReport(ctx, { from: "2025-11-01", to: "2026-10-31" });
    const groceries = report.groups.flatMap((g) => g.categories).find((c) => c.category === "groceries")!;
    // the ten complete months of about 100 euros, not eleven with one at 0 €
    expect(groceries.averageMonths).toBe(10);
    expect(groceries.monthlyAvgCents).toBeGreaterThanOrEqual(9000);
  });

  it("skips one run of missing months and stops at the second", () => {
    const ctx = createContext(without(filler("acc-1", "2024-11-01"), "2026-02", "2026-07", "2026-08"), [A], today);
    expect(isCompleteMonth(ctx, "2026-08")).toBe(false);
    expect(completeMonthsBefore(ctx, "2026-10")).toEqual(["2026-03", "2026-04", "2026-05", "2026-06", "2026-09"]);
  });
});

describe("the month a credit card joined in", () => {
  // the card's rows begin on the 10th of September; the card bill of August was paid as a bill before them
  const rows = (): Transaction[] => [
    ...filler("acc-1", "2025-11-01"),
    ...series("2026-08-20", 1, 1, -40000, { accountId: "acc-1", merchant: "Nordea Gold", category: "card_bill", categorySource: "rule" }),
    ...series("2026-09-10", 2, 10, -1500, { accountId: "card-1", merchant: "Tokmanni", category: "shopping", categorySource: "rule" }),
  ];

  it("counts in the sums of the household, whose money is in bills before the card and in its rows after", () => {
    const ctx = createContext(rows(), [A, C], today);
    expect(isCompleteMonth(ctx, "2026-09")).toBe(false);
    expect(cardsJoinedOnly(ctx, "2026-09")).toBe(true);
    const span = { from: "2026-01-01", to: today };
    expect(fullMonths(ctx, span, [monthIndex("2026-09")])).toEqual([monthIndex("2026-09")]);
    // a category of the card's own account still has no September
    expect(fullMonths(ctx, span, [monthIndex("2026-09")], new Set(["card-1"]))).toEqual([]);
  });

  it("is no joined month when the main account misses it and a savings account has rows", () => {
    const ctx = createContext([...rows().filter((t) => !(t.accountId === "acc-1" && t.bookingDate.startsWith("2026-09"))), ...filler("acc-2", "2025-11-01", 100)], [A, B, C], today);
    expect(cardsJoinedOnly(ctx, "2026-09")).toBe(false);
  });

  it("is no joined month when no card bill was paid before", () => {
    const ctx = createContext(rows().filter((t) => t.category !== "card_bill"), [A, C], today);
    expect(cardsJoinedOnly(ctx, "2026-09")).toBe(false);
  });
});

describe("a reader of consecutive months", () => {
  it("shows no category trend over six months with one missing", () => {
    const ctx = createContext(without(filler("acc-1", "2025-11-01"), "2026-07"), [A], today);
    const report = categoryReport(ctx, { from: "2025-11-01", to: "2026-10-31" });
    const groceries = report.groups.flatMap((g) => g.categories).find((c) => c.category === "groceries")!;
    expect(groceries.trend).toBeNull();
  });

  it("compares a year only over the months after the missing one", () => {
    const ctx = createContext(without(filler("acc-1", "2024-08-01"), "2026-03"), [A], today);
    const plan = planOf(ctx, "year", "2026-09")!;
    expect(plan.target).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"]);
    expect(plan.base[0]).toBe("2025-04");
  });
});

describe("a quiet month that is real", () => {
  it("on a card used in seven months of twelve", () => {
    const card = ["2025-11", "2025-12", "2026-02", "2026-04", "2026-06", "2026-08", "2026-09"].flatMap((m) =>
      series(`${m}-05`, 1, 9, -500, { accountId: "card-1", merchant: "Tokmanni", category: "shopping", categorySource: "rule" }),
    );
    const ctx = createContext([...filler("acc-1", "2025-11-01"), ...card], [A, C], today);
    expect(isCompleteMonth(ctx, "2026-07")).toBe(true);
    expect(isCompleteMonth(ctx, "2026-07", ["card-1"])).toBe(true);
  });

  it("on an account left unused for three months", () => {
    const ctx = createContext(without(filler("acc-1", "2025-11-01"), "2026-05", "2026-06", "2026-07"), [A], today);
    expect(isCompleteMonth(ctx, "2026-06")).toBe(true);
  });

  it("for the household when the account that misses it carries a small share of the spending", () => {
    // the second account spends a twentieth of the first: its missing month is its own
    const ctx = createContext([...filler("acc-1", "2025-11-01", 2000), ...without(filler("acc-2", "2025-11-01", 100), "2026-07")], [A, B], today);
    expect(isCompleteMonth(ctx, "2026-07")).toBe(true);
    expect(isCompleteMonth(ctx, "2026-07", ["acc-2"])).toBe(false);
  });
});
