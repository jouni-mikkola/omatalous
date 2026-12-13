/**
 * The Menot of the first page are one figure on one base: the spending of the flows (consumption and debt), which Tulos
 * adds up. A debt paid from a savings account is spending in the categories and Säästöön in Tulos, so no figure under
 * Menot may hold it: the tile, the month's bars, the usual line, the pace and its usual, the
 * explanation of the tile. The same household is built twice, with and without a loan paid from savings each month, and
 * every figure of those parts of the dashboard must come out the same. A field added later that reads `spend` of a row
 * instead of its flows differs between the two and fails here. What may differ is declared in `menotOf`.
 * Made-up household only.
 */
import { describe, expect, it } from "vitest";
import { dashboardEntries } from "../src/analysis/dashboard-entries.ts";
import { createContext } from "../src/analysis/context.ts";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { buildReports } from "../src/reports/index.ts";
import { type Account, type IsoDate, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: "FI21 1234 5600 0007 85", currency: "EUR", type: "checking" };
const savings: Account = { id: "acc-2", name: "Säästötili", iban: null, currency: "EUR", type: "savings" };
const today: IsoDate = "2026-10-12";
const range = { from: "2026-10-01", to: today };
const MONTHS = ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
const INTEREST = 6_000;
const INSTALMENT = 40_000;

/** Seven months of a salary, two grocery trips and a saving each, and with `loan` the interest and the instalment paid from the savings account. */
function household(loan: boolean): Transaction[] {
  return MONTHS.flatMap((month, i) => [
    tx({ bookingDate: `${month}-05`, amountCents: 300_000, merchant: "Acme Oy", category: "salary" }),
    tx({ bookingDate: `${month}-02`, amountCents: -(18_000 + i * 1_500), merchant: "Prisma", category: "groceries" }),
    tx({ bookingDate: `${month}-10`, amountCents: -(9_000 + (i % 3) * 2_000), merchant: "Prisma", category: "groceries" }),
    tx({ bookingDate: `${month}-06`, amountCents: -50_000, merchant: "Oma siirto", category: "transfer", isTransfer: true }),
    tx({ bookingDate: `${month}-06`, amountCents: 50_000, accountId: "acc-2", merchant: "Oma siirto", category: "transfer", isTransfer: true }),
    ...(loan
      ? [
          tx({ bookingDate: `${month}-08`, amountCents: -INTEREST, accountId: "acc-2", merchant: "Esimerkkipankki Oyj", category: "interest" }),
          tx({ bookingDate: `${month}-09`, amountCents: -INSTALMENT, accountId: "acc-2", merchant: "Esimerkkipankki Oyj", category: "mortgage" }),
        ]
      : []),
  ]);
}

const inputs = NO_INPUTS;
const dashboardOf = (loan: boolean) => buildDashboard(createContext(household(loan), [checking, savings], today), range, [], inputs);

/**
 * The parts of the dashboard that show Menot, with what may hold the loan declared: the categories of the month list it
 * (the first page names it beside them), and a month's `fromSavingsCents` is the difference itself.
 */
function menotOf(d: ReturnType<typeof dashboardOf>) {
  // every other field of the overview, one added later too, is compared
  const { categories, months, ...rest } = d.overview;
  return {
    // the gross Menot (grossSpendCents, grossNetCents, and ownNetCents built on it) is the one that holds the loan
    overview: { ...rest, completeTotals: rest.completeTotals && { ...rest.completeTotals, grossSpendCents: 0, grossNetCents: 0, ownNetCents: 0 }, months: months.map((m) => ({ ...m, fromSavingsCents: 0, grossSpendCents: 0, regularSpendCents: 0, grossNetCents: 0 })), categories: { ...categories, rows: [], otherCents: 0, fromSavingsCents: 0 } },
    pace: d.pace,
  };
}

describe("the Menot of the first page, with a loan paid from savings every month", () => {
  const withLoan = dashboardOf(true);
  const without = dashboardOf(false);

  it("is a household where the loan is spending and Menot have figures to compare", () => {
    expect(withLoan.overview.months.at(-1)!.fromSavingsCents).toBe(INTEREST + INSTALMENT);
    expect(without.overview.months.at(-1)!.fromSavingsCents).toBe(0);
    expect(withLoan.overview.categories.fromSavingsCents).toBe(INTEREST + INSTALMENT);
    const m = menotOf(withLoan);
    expect(m.overview.usualSpendCents).not.toBeNull();
    expect(m.pace.expected).not.toBeNull();
    expect(m.pace.projection).not.toBeNull();
    expect(m.pace.previous).not.toBeNull();
  });

  it("holds the loan in no figure under Menot: the tile, bars, usual line, pace, its usual", () => {
    expect(menotOf(withLoan)).toEqual(menotOf(without));
  });

  it("keeps a payment from savings in the category total and its change on either side", () => {
    const before = tx({ bookingDate: "2026-09-09", amountCents: -40000, accountId: savings.id, category: "mortgage" });
    const current = tx({ bookingDate: "2026-10-09", amountCents: -10000, accountId: checking.id, category: "mortgage" });
    const ctx = createContext([...household(false), before, current], [checking, savings], today);
    const d = buildDashboard(ctx, range);
    expect(d.top.totalCents).toBe(46000);
    expect(d.top.comparison?.changeCents).toBe(-32500);
    expect(d.front!.month.spendChange!.cents).toBe(7500);
    const previous = { from: "2026-09-01", to: "2026-09-12" };
    expect(dashboardEntries(ctx, previous, "categories").totalCents).toBe(78500);
    expect(dashboardEntries(ctx, previous, "spend").totalCents).toBe(38500);
    expect(dashboardEntries(ctx, previous, "categories", "mortgage").totalCents).toBe(40000);
  });

  it("leaves the loan in the categories of Raportit, so the two households do differ there", () => {
    // the usual month is read from complete months, so the window is the whole history
    const window = { from: `${MONTHS[0]}-01`, to: today };
    const reportOf = (loan: boolean) => buildReports({ ctx: createContext(household(loan), [checking, savings], today), range: window, balances: [] }, ["spendingMonths"]).spendingMonths;
    const [held, left] = [reportOf(true), reportOf(false)];
    expect(held.totalCents).toBeGreaterThan(left.totalCents);
    expect(left.typicalFlowCents).not.toBeNull();
    expect(held.typicalCents!).toBeGreaterThan(left.typicalCents!);
    expect(held.typicalFlowCents).toBe(left.typicalFlowCents);
  });
});
