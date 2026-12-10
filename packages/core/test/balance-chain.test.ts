/**
 * The bank's running balance as a check of an account's rows (`rowBalanceChain`) and its place beside the balances of
 * the days (`withRowChain`). Made-up rows and sums.
 */
import { describe, expect, it } from "vitest";
import { type ChainRow, type ReconcileResult, rowBalanceChain, withRowChain } from "../src/index.ts";

/** Rows in the bank's order, each with the balance after it, starting from `opening`. */
function chained(opening: number, rows: readonly [day: string, cents: number][]): ChainRow[] {
  let balance = opening;
  return rows.map(([bookingDate, amountCents]) => ({ bookingDate, amountCents, balanceAfterCents: (balance += amountCents) }));
}

/** A month as a current account has it: several rows a day, a day whose rows cancel out, days with no row. */
const MONTH = chained(120_000, [
  ["2026-03-02", -4550],
  ["2026-03-02", -1290],
  ["2026-03-02", 250_000],
  ["2026-03-05", -89_000],
  ["2026-03-06", 5000],
  ["2026-03-06", -5000],
  ["2026-03-09", -10_550],
  ["2026-03-09", -10_550],
  ["2026-03-12", -3300],
  ["2026-03-13", -720],
]);

const unknown: ReconcileResult = { type: null, sign: 1, status: "unknown", reason: "too_few", provedFrom: null, provedTo: null, lastMatchedTo: null, intervals: [] };

describe("the chain of the rows' own balances", () => {
  it("holds whatever order the rows of a day are stored in, also over two equal payments and a day that cancels out", () => {
    const shuffled = [MONTH[2]!, MONTH[0]!, MONTH[1]!, ...MONTH.slice(3).reverse()];
    expect(rowBalanceChain(shuffled)).toEqual({ rows: 10, fromDay: "2026-03-02", toDay: "2026-03-13", breaks: [], usable: true });
  });

  it("names the day after a lost row and the sum that is missing", () => {
    // the only row of its day is gone: the next day opens 33,00 lower than the day before closed
    expect(rowBalanceChain(MONTH.filter((r) => r.bookingDate !== "2026-03-12"))!.breaks).toEqual([{ day: "2026-03-13", diffCents: -3300 }]);
    // before a day whose rows cancel out there is no one opening to measure from
    expect(rowBalanceChain(MONTH.filter((r) => r.bookingDate !== "2026-03-05"))!.breaks).toEqual([{ day: "2026-03-06", diffCents: null }]);
    // one of three rows of a day is gone: the day has two openings, and no one sum to name
    expect(rowBalanceChain(MONTH.filter((_, i) => i !== 1))!.breaks).toEqual([{ day: "2026-03-02", diffCents: null }]);
  });

  it("shows a row stored twice", () => {
    expect(rowBalanceChain([...MONTH, MONTH[8]!])!.breaks).toEqual([{ day: "2026-03-12", diffCents: null }]);
  });

  it("has no answer for a bank that sends no balance on its rows, and says nothing of the days before the first one", () => {
    const bare = MONTH.map((r) => ({ ...r, balanceAfterCents: null }));
    expect(rowBalanceChain(bare)).toBeNull();
    // the rows of a file from before the bank's own history, with a hole of their own
    const older: ChainRow[] = [{ bookingDate: "2026-02-10", amountCents: -500, balanceAfterCents: null }];
    expect(rowBalanceChain([...older, ...MONTH])).toMatchObject({ rows: 10, fromDay: "2026-03-02", breaks: [] });
  });

  it("counts a row without a balance as a row of its step: it fills the hole it fits and is a difference where there is none", () => {
    const fromFile: ChainRow = { bookingDate: "2026-03-12", amountCents: -3300, balanceAfterCents: null };
    expect(rowBalanceChain([...MONTH.filter((r) => r.bookingDate !== "2026-03-12"), fromFile])!.breaks).toEqual([]);
    // the bank's chain is whole without it: the row is one too many
    expect(rowBalanceChain([...MONTH, { ...fromFile, bookingDate: "2026-03-10", amountCents: -2000 }])!.breaks).toEqual([{ day: "2026-03-12", diffCents: 2000 }]);
    expect(rowBalanceChain([...MONTH.filter((r) => r.bookingDate !== "2026-03-05"), { ...fromFile, bookingDate: "2026-03-05", amountCents: -89_000 }])!.breaks).toEqual([]);
  });

  it("is not read where the days break too often to be a check: a balance that does not follow the booking days", () => {
    // every row carries the balance of two rows later
    const odd = MONTH.map((r, i) => ({ ...r, balanceAfterCents: MONTH[(i + 2) % MONTH.length]!.balanceAfterCents }));
    const chain = rowBalanceChain(odd)!;
    expect(chain.usable).toBe(false);
    expect(withRowChain(unknown, chain)).toBe(unknown);
  });
});

describe("one verdict of the days' balances and the rows' own", () => {
  it("proves the rows where the days' balances cannot say yet, and a break is a difference whatever they say", () => {
    expect(withRowChain(unknown, rowBalanceChain(MONTH))).toMatchObject({ status: "proved", reason: null, provedFrom: "2026-03-02", provedTo: "2026-03-13", chain: { rows: 10 } });
    const proved: ReconcileResult = { ...unknown, status: "proved", reason: null, type: "CLBD" };
    expect(withRowChain(proved, rowBalanceChain(MONTH.filter((r) => r.bookingDate !== "2026-03-12")))).toMatchObject({ status: "differs", chain: { breaks: [{ day: "2026-03-13" }] } });
    expect(withRowChain(proved, null)).toBe(proved);
  });
});
