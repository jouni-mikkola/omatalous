/**
 * A saved car loan's series is the household's word that those payments are the car's loan, so their category is
 * Autolaina, not the lender rule's (`declared-loans.ts`). Made-up lender and sums only.
 */
import { describe, expect, it } from "vitest";
import { createContext, spendTotals } from "../src/analysis/context.ts";
import { toDayRange } from "../src/analysis/period.ts";
import { CATEGORIES } from "../src/categories.ts";
import { categoryLabel } from "../src/category-names.ts";
import { addMonths } from "../src/dates.ts";
import { loanProposals } from "../src/loan-detect.ts";
import { normalizeMerchant } from "../src/merchant.ts";
import { enrichTransactions } from "../src/pipeline.ts";
import { type Account, type Loan, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const TODAY = "2026-10-20";
const LENDER = "ESIMERKKIRAHOITUS OY";
const checking: Account = { id: "chk", name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" };
const merchant = normalizeMerchant(LENDER, "VIITE 1234 5678");
const KEY = `out:chk:${merchant}`;

const rows: Transaction[] = Array.from({ length: 8 }, (_, i) =>
  tx({ id: `p${i}`, accountId: "chk", bookingDate: `${addMonths("2026-10", i - 7)}-12`, amountCents: -41_250, counterparty: LENDER, description: "VIITE 1234 5678", merchant }),
);

const saved = (kind: Loan["kind"], seriesKey: string | null): Loan => ({
  id: "l-1", name: "Auto", lender: null, kind, grantedCents: null, balanceCents: 1_800_000, balanceDate: "2026-10-01", rateBp: 590, reference: null, marginBp: null,
  repayment: "annuity", intervalMonths: 1, paymentCents: 41_250, endDate: null, limitCents: null, seriesKey,
});

function enriched(loans?: readonly Loan[], from: readonly Transaction[] = rows): Transaction[] {
  const changed = new Map(enrichTransactions(from, [checking], [], undefined, undefined, undefined, undefined, loans).map((t) => [t.id, t]));
  return from.map((t) => changed.get(t.id) ?? t);
}
const categories = (list: readonly Transaction[]) => [...new Set(list.map((t) => t.category))];
const debt = (list: readonly Transaction[]) => spendTotals(createContext(list, [checking], TODAY), toDayRange({ from: "2026-03-01", to: "2026-10-31" })).debtCents;

describe("the payments of a saved car loan", () => {
  it("are loans of no named kind until the loan is saved, and the label does not call them consumer credit", () => {
    expect(categories(enriched())).toEqual(["loans"]);
    expect(categoryLabel(CATEGORIES.find((c) => c.id === "loans")!, "fi")).toBe("Muut lainat ja luotot");
  });

  it("are Autolaina once the car loan names their series, with the same debt service to the cent", () => {
    const named = enriched([saved("car", KEY)]);
    expect(categories(named)).toEqual(["car_loan"]);
    expect(categoryLabel(CATEGORIES.find((c) => c.id === "car_loan")!, "fi")).toBe("Autolaina");
    expect(debt(named)).toBe(debt(enriched()));
    expect(debt(named)).toBe(8 * 41_250);
  });

  it("a consumer credit of the same series keeps them as they were, and a car loan with no series moves none", () => {
    expect(categories(enriched([saved("consumer", KEY)]))).toEqual(["loans"]);
    expect(categories(enriched([saved("car", null)]))).toEqual(["loans"]);
  });

  it("return to loans when the car loan is removed, and the saved loan is not proposed again", () => {
    const named = enriched([saved("car", KEY)]);
    expect(categories(enriched([], named))).toEqual(["loans"]);
    expect(loanProposals(createContext(named, [checking], TODAY), { marks: [], expectedBills: [], loans: [saved("car", KEY)] })).toEqual([]);
  });

  it("a row the household gave a category of its own stays", () => {
    const own = rows.map((t, i) => (i === 0 ? { ...t, category: "car", categorySource: "user" as const } : t));
    expect(enriched([saved("car", KEY)], own).map((t) => t.category)).toEqual(["car", ...Array.from({ length: 7 }, () => "car_loan")]);
  });
});
