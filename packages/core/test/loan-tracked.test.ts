/**
 * A saved loan's balance moved forward over its booked rows (`trackedBalance`, `trackedInputs`). Made-up loans only.
 */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { trackedBalance } from "../src/loan-tracked.ts";
import { buildReports } from "../src/reports/index.ts";
import { seriesId } from "../src/series-id.ts";
import type { Account, Loan } from "../src/types.ts";
import { tx } from "./helpers.ts";

const LENDER = "Esimerkkirahoitus";
const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const loan = (over: Partial<Loan> = {}): Loan => ({
  id: "car",
  name: "Autolaina",
  lender: LENDER,
  kind: "car",
  grantedCents: null,
  balanceCents: 1_000_000,
  balanceDate: "2026-08-01",
  rateBp: 600,
  reference: null,
  marginBp: null,
  repayment: "annuity",
  intervalMonths: 1,
  paymentCents: 40_000,
  endDate: null,
  limitCents: null,
  seriesKey: seriesId({ direction: "out", accountId: "acc-1", merchant: LENDER, product: 40_000 }),
  ...over,
});

describe("the tracked balance", () => {
  it("each payment lowers the balance on its day, an extra one too, with the interest of the days between", () => {
    // 10 000 € at 6 %: 31 days cost 50,96 €, the next 14 days 22,21 € and the 16 after them 18,87 €
    const rows = [
      { date: "2026-09-01", cents: 40_000 },
      { date: "2026-09-15", cents: 250_000 },
      { date: "2026-10-01", cents: 40_000 },
    ];
    expect(trackedBalance(loan(), rows.slice(0, 1), "2026-10-09")).toEqual({ cents: 965_096, date: "2026-09-01" });
    expect(trackedBalance(loan(), rows, "2026-10-09")).toEqual({ cents: 679_204, date: "2026-10-01" });
    // a row after the day asked is not counted yet
    expect(trackedBalance(loan(), rows, "2026-09-20")).toEqual({ cents: 717_317, date: "2026-09-15" });
  });

  it("a credit the lender paid in raises the balance", () => {
    const rows = [
      { date: "2026-08-11", cents: -200_000 },
      { date: "2026-08-31", cents: 30_000 },
    ];
    expect(trackedBalance(loan({ balanceCents: 500_000 }), rows, "2026-10-09")).toEqual({ cents: 673_126, date: "2026-08-31" });
  });

  it("a loan with no rate, no series or no row since its balance stays as typed", () => {
    const rows = [{ date: "2026-09-01", cents: 40_000 }];
    expect(trackedBalance(loan({ rateBp: null }), rows, "2026-10-09")).toBeNull();
    expect(trackedBalance(loan({ seriesKey: null }), rows, "2026-10-09")).toBeNull();
    expect(trackedBalance(loan({ balanceDate: "2026-09-01" }), rows, "2026-10-09")).toBeNull();
  });

  it("the report's row owes what the rows leave, dated at the newest row, and the plan runs on from there", () => {
    const paid = (bookingDate: string, euros: number) => tx({ bookingDate, amountCents: -euros * 100, merchant: LENDER, category: "loans" });
    const rows = [paid("2026-09-01", 400), paid("2026-09-15", 2500), paid("2026-10-01", 400), tx({ bookingDate: "2026-09-03", amountCents: -5_000 })];
    const ctx = createContext(rows, [checking], "2026-10-09");
    const balances = [{ id: checking.id, name: checking.name, type: checking.type, balanceCents: 200_000, ownerName: null, balanceAt: null }];
    const report = (loans: Loan[]) => buildReports({ ctx, range: { from: "2026-08-01", to: "2026-10-09" }, balances, inputs: { marks: [], expectedBills: [], loans } }).loans;
    const row = report([loan()]).loans[0]!;
    expect(row).toMatchObject({ balance: { cents: 679_204, unknown: null }, balanceDate: "2026-10-01", trackedFrom: "2026-08-01" });
    expect(row.payment.date).toBe("2026-11-01");
    // the same loan with no rows of its own is moved by its plan alone and pays off later
    const byPlan = report([loan({ seriesKey: null })]).loans[0]!;
    expect(byPlan.trackedFrom).toBeUndefined();
    expect(row.payoff.date! < byPlan.payoff.date!).toBe(true);
  });

  it("the payments of the year are split by lender into base and extra, and add up to the total", () => {
    const paid = (bookingDate: string, euros: number) => tx({ bookingDate, amountCents: -euros * 100, merchant: LENDER, category: "loans" });
    const rows = [paid("2026-06-01", 400), paid("2026-07-01", 400), paid("2026-08-01", 400), paid("2026-09-01", 2500), paid("2026-10-01", 400)];
    const ctx = createContext(rows, [checking], "2026-10-09");
    const { paid: year } = buildReports({ ctx, range: { from: "2026-08-01", to: "2026-10-09" }, balances: [], inputs: { marks: [], expectedBills: [], loans: [] } }).loans;
    expect(year.months).toHaveLength(12);
    expect(year.months.at(-1)).toBe("2026-10");
    expect(year.lenders).toMatchObject([{ name: LENDER, ended: false, baseNowCents: 40_000, cents: 410_000 }]);
    expect(year.lenders[0]!.extraCents.at(-2)).toBe(210_000);
    expect(year.totalCents).toBe(year.lenders.reduce((sum, l) => sum + l.cents, 0));
  });
});
