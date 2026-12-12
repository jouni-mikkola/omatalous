import { describe, expect, it } from "vitest";
import type { DebtCost } from "../src/debt-cost.ts";
import { debtQuality, type QualityInput } from "../src/debt-quality.ts";
import { loanInterestPaid } from "../src/loan-interest-paid.ts";
import type { Loan, LoanKind } from "../src/types.ts";

const cost = (costClass: DebtCost["costClass"], cents: number | null): DebtCost => ({
  rateMilli: costClass === null ? null : 1,
  costClass,
  next12: cents === null ? null : { cents, interestCents: cents, feeCents: 0 },
  leftCents: null,
  feePerPaymentCents: null,
  unknown: null,
});
const debt = (id: string, kind: LoanKind, balance: number | null, c: DebtCost | null): QualityInput => ({ id, kind, balance: balance === null ? { cents: null, unknown: "rate" } : { cents: balance, unknown: null }, cost: c });

describe("debtQuality", () => {
  it("places a debt by its cost first, then by its kind, and orders the groups dear first", () => {
    const groups = debtQuality([
      debt("mortgage", "mortgage", 20_000_000, cost("cheap", 600_000)),
      debt("car", "car", 1_000_000, cost("cheap", 50_000)),
      debt("flex", "credit_line", 100_000, cost("very_dear", 20_000)),
      debt("old-mortgage", "mortgage", 5_000_000, cost("dear", 400_000)),
      debt("card", "card", 50_000, null),
      debt("student", "student", 800_000, null),
      debt("paid", "consumer", 0, null),
    ]);
    expect(groups.map((g) => [g.group, g.ids])).toEqual([
      ["dear", ["flex", "old-mortgage", "card"]],
      ["wearing", ["car"]],
      ["cheap", ["mortgage"]],
      ["unknown", ["student"]],
    ]);
    expect(groups[1]).toMatchObject({ balanceCents: 1_000_000, costCents: 50_000 });
  });

  it("tells no sum of a group where a debt has no balance or no cost", () => {
    const [dear] = debtQuality([debt("a", "consumer", 100_000, cost("dear", 15_000)), debt("b", "consumer", null, cost("dear", 5_000)), debt("c", "card", 10_000, null)]);
    expect(dear).toMatchObject({ group: "dear", balanceCents: null, costCents: null });
  });
});

describe("loanInterestPaid", () => {
  const loan: Loan = { id: "l", name: "l", lender: null, kind: "consumer", grantedCents: null, balanceCents: 1_000_000, balanceDate: "2026-01-01", rateBp: 600, reference: null, marginBp: null, repayment: "annuity", intervalMonths: 1, paymentCents: 20_000, endDate: null, limitCents: null, seriesKey: null };

  it("adds the interest of the payments due in the window and says where it starts", () => {
    // 1.2., 1.3. and 1.4.: 50 €, 49,25 € and 48,50 €
    expect(loanInterestPaid(loan, "2026-04-01", "2026-01-01")).toEqual({ cents: 14_775, unknown: null, from: "2026-01-01" });
    // the window began before the balance date: it counts from there
    expect(loanInterestPaid(loan, "2026-04-01", "2025-04-01").from).toBe("2026-01-01");
    expect(loanInterestPaid(loan, "2026-04-01", "2026-03-01").cents).toBe(4_850);
  });

  it("names the missing rate and the day before the balance", () => {
    expect(loanInterestPaid({ ...loan, rateBp: null }, "2026-04-01", "2026-01-01")).toMatchObject({ cents: null, unknown: "rate" });
    expect(loanInterestPaid(loan, "2025-12-01", "2025-01-01")).toMatchObject({ cents: null, unknown: "before_balance_date" });
  });
});
