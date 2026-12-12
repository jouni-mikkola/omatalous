import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { incomeTypeOf } from "../src/analysis/income.ts";
import { categorize, compileRules } from "../src/categorize.ts";
import { claimPeriod } from "../src/expense-claim.ts";
import { incomeReport } from "../src/reports/income.ts";
import { taxYearDays, taxYearReport } from "../src/reports/tax-year.ts";
import { type Account, NO_INPUTS } from "../src/types.ts";
import { isExpenseClaimText } from "../src/wording.ts";
import { fold } from "../src/merchant.ts";
import { series, tx } from "./helpers.ts";

const ACCOUNTS: Account[] = [{ id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" }];
const TODAY = "2026-11-20";

describe("a cost claim an employer pays back", () => {
  it("is told by its words in three languages, with the claim's days or number glued on", () => {
    for (const text of ["MATKALASKU2025-07-12-2025-07-26Nro123456", "Matkalasku 12.-26.7.2025", "KULULASKU 4411", "Kilometrikorvaus 10/2026", "Matkakulut syyskuu", "RESERÄKNING 2026-03", "Kostnadsersättning", "Travel expenses 0915", "EXPENSE REPORT 77", "Kokopäiväraha 3/2026", "OSAPAIVARAHA"]) expect(isExpenseClaimText(fold(text)), text).toBe(true);
    // a word that only holds one of them, pay, and a shop's refund are no claim
    for (const text of ["MATKALASKUTUS OY", "PALKKA 10/2026", "HYVITYS", "VAKUUTUSKORVAUS", "MATKAHUOLTO"]) expect(isExpenseClaimText(fold(text)), text).toBe(false);
  });

  it("reads the days of the trip from the layouts payroll systems write", () => {
    // the payroll system of one employer: ISO days glued to the word and to the claim's number
    expect(claimPeriod("MATKALASKU2025-07-12-2025-07-26Nro123456")).toEqual({ from: "2025-07-12", to: "2025-07-26" });
    expect(claimPeriod("Matkalasku 2026-03-02 - 2026-03-04")).toEqual({ from: "2026-03-02", to: "2026-03-04" });
    expect(claimPeriod("Travel expenses 2026-03-02/2026-03-04")).toEqual({ from: "2026-03-02", to: "2026-03-04" });
    // another's: Finnish days, the start as short as the end allows
    expect(claimPeriod("Matkalasku 12.7.2025-26.7.2025")).toEqual({ from: "2025-07-12", to: "2025-07-26" });
    expect(claimPeriod("Matkalasku 28.6.-3.7.2025 nro 88")).toEqual({ from: "2025-06-28", to: "2025-07-03" });
    expect(claimPeriod("Kulukorvaus 12.–26.7.2025")).toEqual({ from: "2025-07-12", to: "2025-07-26" });
    // over the new year the start is in the year before
    expect(claimPeriod("Matkalasku 29.12.-2.1.2026")).toEqual({ from: "2025-12-29", to: "2026-01-02" });
  });

  it("tells no days where the text names none it can trust", () => {
    for (const text of [null, "", "MATKALASKU 09/2026", "MATKALASKU123456", "Matkalasku 12.7.2025", "MATKALASKU2025-07-26-2025-07-12", "MATKALASKU2025-02-30-2025-03-02", "Matkalasku 1.1.2023-1.6.2025", "Lasku 112025-07-12-2025-07-261"]) expect(claimPeriod(text), String(text)).toBeNull();
  });

  it("is a reimbursement though the bank calls the payment pay, and a kind of income of its own that is not earned", () => {
    const rules = compileRules([]);
    for (const text of ["MATKALASKU2025-07-12-2025-07-26Nro123456", "Kilometrikorvaus 10/2026", "Reseräkning 2026-03", "Expense claim 77"]) {
      const row = { merchant: "Esimerkki Oy", counterparty: "ESIMERKKI OY", description: text, mcc: null, bankTxnCode: "PMNT-RCDT-SALA", amountCents: 45600 };
      expect(categorize(row, rules).category, text).toBe("reimbursements");
      expect(incomeTypeOf({ ...row, category: "reimbursements" }), text).toBe("expense_claim");
    }
    expect(incomeTypeOf({ merchant: "Vakuutus Oy", counterparty: null, description: "KORVAUS", category: "reimbursements", amountCents: 100 })).toBe("refunds");
  });

  it("stands apart from pay and refunds in the income report and in Verovuosi, each payment with the days it is for", () => {
    const pay = { merchant: "Esimerkki Oy", counterparty: "ESIMERKKI OY", categorySource: "rule" as const };
    const rows = [
      ...series("2026-01-15", 30, 10, 300000, { ...pay, category: "salary" }),
      tx({ ...pay, category: "reimbursements", description: "MATKALASKU2026-03-02-2026-03-06Nro1001", bookingDate: "2026-03-20", amountCents: 61250 }),
      tx({ ...pay, category: "reimbursements", description: "MATKALASKU2026-05-11-2026-05-12Nro1002", bookingDate: "2026-05-29", amountCents: 18800 }),
      tx({ merchant: "Toinen Ab", counterparty: "TOINEN AB", categorySource: "rule", category: "reimbursements", description: "Kulukorvaus huhtikuu", bookingDate: "2026-05-05", amountCents: 4200 }),
      tx({ merchant: "Kauppa", categorySource: "rule", category: "reimbursements", description: "HYVITYS", bookingDate: "2026-04-10", amountCents: 1500 }),
      ...series("2026-01-01", 2, 160, -2500, { merchant: "K-Market", category: "groceries", categorySource: "rule" }),
    ];
    const ctx = createContext(rows, ACCOUNTS, TODAY);
    const report = incomeReport(ctx, { from: "2026-01-01", to: TODAY });
    const claims = report.types.find((t) => t.type === "expense_claim")!;
    expect(claims).toMatchObject({ label: "Matka- ja kulukorvaukset", earned: false, share: null, totalCents: 61250 + 18800 + 4200 });
    expect(claims.payers.map((p) => [p.payer, p.totalCents])).toEqual([
      ["Esimerkki Oy", 80050],
      ["Toinen Ab", 4200],
    ]);
    expect(claims.payers[0]!.rows.map((r) => r.period)).toEqual([
      { from: "2026-05-11", to: "2026-05-12" },
      { from: "2026-03-02", to: "2026-03-06" },
    ]);
    // a claim that names no days has none
    expect(claims.payers[1]!.rows[0]).not.toHaveProperty("period");
    expect(report.types.find((t) => t.type === "refunds")).toMatchObject({ totalCents: 1500 });
    expect(report.earnedCents).toBe(report.types.find((t) => t.type === "salary")!.totalCents);
    const year = { from: "2026-01-01", to: TODAY };
    const tax = taxYearReport(ctx, year, incomeReport(ctx, taxYearDays(ctx, year)), NO_INPUTS);
    expect(tax.income.types.find((t) => t.type === "expense_claim")).toMatchObject({ earned: false, totalCents: 84250 });
    expect(tax.income.earnedCents).toBe(report.earnedCents);
    expect(tax.income.claimsCents).toBe(84250);
    expect(tax.income.otherCents).toBe(1500);
  });
});
