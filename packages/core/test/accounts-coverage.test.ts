/**
 * Which months every account of the scope has data for (analysis/coverage.ts, `accountsCoverage`), and the comparisons
 * that read it: the year comparison, the period against the one before, the months that cost more than usual.
 * Made-up data: groceries every third day on accounts that start and end on days the tests choose.
 */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { accountsCoverage, comparableWith, monthSpan, sameAccounts } from "../src/analysis/coverage.ts";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account, Transaction } from "../src/types.ts";
import { series } from "./helpers.ts";

const today = "2026-10-09";
const account = (id: string): Account => ({ id, name: id, iban: null, currency: "EUR", type: "checking" });
const ids = ["a", "b", "c"];
const accounts = ids.map(account);

/** Groceries every third day on `id` from `start`, up to `end` (default: today). */
const spend = (id: string, start: string, end = today, cents = -3000, category = "groceries"): Transaction[] =>
  series(start, 3, 1000, cents, { accountId: id, category, merchant: category === "groceries" ? "K-Market" : "Ravintola Esimerkki" }).filter((t) => t.bookingDate <= end);

const ctxOf = (rows: Transaction[]) => createContext([...rows].sort((x, y) => x.bookingDate.localeCompare(y.bookingDate)), accounts, today);
const cmp = (rows: Transaction[], earlier: string, later: string) => accountsCoverage(ctxOf(rows)).compare(monthSpan(earlier), monthSpan(later));

describe("which accounts two periods can be compared on", () => {
  it("one account from long ago is shared, and nothing is left out", () => {
    const c = cmp(spend("a", "2024-01-01"), "2025-03", "2026-03")!;
    expect([...c.shared]).toEqual(["a"]);
    expect(c.leftOut).toBe(false);
    expect(accountsCoverage(ctxOf(spend("a", "2024-01-01"))).firstMonth).toBe("2024-01");
  });

  it("leaves out an account that began between the periods, from both sides", () => {
    const rows = [...spend("a", "2024-01-01"), ...spend("b", "2025-05-10")];
    // before b began on both sides: it has no rows to leave out
    expect(cmp(rows, "2024-02", "2025-02")).toMatchObject({ leftOut: false });
    // b began inside the earlier month, or between the months: it is left out of both
    for (const [e, l] of [["2025-05", "2026-05"], ["2025-02", "2026-02"]] as const) {
      const c = cmp(rows, e, l)!;
      expect([...c.shared]).toEqual(["a"]);
      expect(c.leftOut).toBe(true);
    }
    // both months hold b whole
    const both = cmp(rows, "2025-08", "2026-08")!;
    expect([...both.shared].sort()).toEqual(["a", "b"]);
    expect(both.leftOut).toBe(false);
  });

  it("lets a first row in the first days of a month count that month, as the history does", () => {
    const early = [...spend("a", "2024-01-01"), ...spend("b", "2025-05-03")];
    expect([...cmp(early, "2025-05", "2026-05")!.shared].sort()).toEqual(["a", "b"]);
    // a first row on the 10th is a month in part
    expect([...cmp([...spend("a", "2024-01-01"), ...spend("b", "2025-05-10")], "2025-05", "2026-05")!.shared]).toEqual(["a"]);
  });

  it("is no comparison when no account was in the data at the earlier period, and an account without rows is no gap", () => {
    const rows = spend("a", "2024-01-01");
    expect(cmp(rows, "2023-08", "2024-08")).toBeNull();
    expect(cmp(rows, "2025-08", "2026-08")!.leftOut).toBe(false);
    expect(accountsCoverage(ctxOf([])).firstMonth).toBeNull();
  });

  it("leaves out an account that ended inside the later period, not one that ended before both", () => {
    const rows = [...spend("a", "2024-01-01"), ...spend("b", "2024-01-01", "2026-05-31")];
    // b's last row is its own day, the 30th or 31st of May
    const lastB = rows.filter((t) => t.accountId === "b").at(-1)!.bookingDate;
    const wide = (e: [string, string], l: [string, string]) => accountsCoverage(ctxOf(rows)).compare({ from: e[0], to: e[1] }, { from: l[0], to: l[1] })!;
    // January to September: b stops in May, so it has not the whole of the later period
    const inside = wide(["2025-01-01", "2025-09-30"], ["2026-01-01", "2026-09-30"]);
    expect([...inside.shared]).toEqual(["a"]);
    expect(inside.leftOut).toBe(true);
    // January to May: b has the whole of both
    expect(wide(["2025-01-01", "2025-05-31"], ["2026-01-01", lastB]).leftOut).toBe(false);
    // September against August: b stopped before both and has no row in either
    expect(wide(["2026-08-01", "2026-08-31"], ["2026-09-01", "2026-09-30"]).leftOut).toBe(false);
  });

  it("counts an account that only brings money in", () => {
    const pay = series("2025-06-10", 30, 20, 250000, { accountId: "c", category: "salary", merchant: "ESIMERKKI OY" }).filter((t) => t.bookingDate <= today);
    const rows = [...spend("a", "2024-01-01"), ...pay];
    const c = cmp(rows, "2025-02", "2026-02")!;
    expect([...c.shared]).toEqual(["a"]);
    // it carries no spending, so the comparison is still told, on the shared account
    expect(c.leftOut).toBe(true);
    expect(comparableWith(ctxOf(rows), monthSpan("2025-02"), monthSpan("2026-02"))).not.toBeNull();
    expect([...cmp(rows, "2025-08", "2026-08")!.shared].sort()).toEqual(["a", "c"]);
  });

  it("tells a comparison only while the accounts left out carry a tenth of the spending at most", () => {
    const ctx = (cents: number) => ctxOf([...spend("a", "2024-01-01"), ...spend("n", "2026-02-10", today, cents)]);
    const earlier = monthSpan("2025-06");
    const later = monthSpan("2026-06");
    expect(comparableWith(ctx(-300), earlier, later)).not.toBeNull();
    expect(comparableWith(ctx(-600), earlier, later)).toBeNull();
    expect(sameAccounts(ctx(-300), earlier, later)).toBe(false);
  });
});

describe("the changes of a period leave out the accounts one period lacks", () => {
  const range = { from: "2026-01-01", to: "2026-09-30" };
  const reportsOf = (rows: Transaction[]) => buildReports({ ctx: ctxOf(rows), range, balances: [] });


  it("with the same accounts in both periods the compared figures are the totals", () => {
    const r = reportsOf(spend("a", "2024-01-01"));
    expect(r.categories.comparedTotalCents).toBe(r.categories.totalCents);
    expect(r.categories.groups[0]!.comparedCents).toBe(r.categories.groups[0]!.totalCents);
  });
});

describe("the period against the one before", () => {
  const dashboard = (rows: Transaction[], from: string, to: string) => buildDashboard(ctxOf(rows), { from, to });

  it("is not told while an account joined between the two periods", () => {
    const rows = [...spend("a", "2024-01-01"), ...spend("b", "2026-09-01")];
    expect(dashboard(rows, "2026-09-01", "2026-09-30").comparable).toBe(false);
    // July: b had not begun in either period
    expect(dashboard(rows, "2026-07-01", "2026-07-31").comparable).toBe(true);
    // near miss: b joined long before
    expect(dashboard([...spend("a", "2024-01-01"), ...spend("b", "2025-01-01")], "2026-09-01", "2026-09-30").comparable).toBe(true);
  });

  it("is told after an account closed before both periods, and for the period it closed in on the account left", () => {
    const rows = [...spend("a", "2024-01-01"), ...spend("b", "2024-01-01", "2026-05-31")];
    expect(dashboard(rows, "2026-09-01", "2026-09-30")).toMatchObject({ comparable: true, leftOutAccounts: false });
    // b has rows in May and none in June: it is left out, it carries none of June's spending, so the comparison is told on a
    const june = dashboard(rows, "2026-06-01", "2026-06-30");
    expect(june).toMatchObject({ comparable: true, leftOutAccounts: true });
    const previousSpend = (d: typeof june) => d.categories.reduce((sum, c) => sum + c.previousCents, 0);
    expect(previousSpend(june)).toBe(previousSpend(dashboard(spend("a", "2024-01-01"), "2026-06-01", "2026-06-30")));
  });
});
