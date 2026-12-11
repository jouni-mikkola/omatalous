import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { coversCategories, expectedEverydayRangePerDay, expectedFor, usualGap } from "../src/analysis/expected.ts";
import { addDays, daysInMonth } from "../src/dates.ts";
import { plannedLoanRow } from "../src/loan-planned-row.ts";
import { seriesId } from "../src/series-id.ts";
import { type Account, type IsoDate, type Loan, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: "FI21 1234 5600 0007 85", currency: "EUR", type: "checking" };
const card: Account = { id: "card", name: "Luottokortti", iban: null, currency: "EUR", type: "credit_card" };

const TODAY = "2026-10-09";
const FIRST = "2026-03-01";

/** A purchase of `cents` every day from the first of March to the last day of September, a shop of its own each time so that no series forms. */
const shopping = (cents = 4000, accountId = "acc-1"): Transaction[] => {
  const rows: Transaction[] = [];
  for (let d: IsoDate = FIRST, n = 0; d <= "2026-09-30"; d = addDays(d, 1), n++) rows.push(tx({ accountId, bookingDate: d, amountCents: -cents, merchant: `Kauppa ${accountId} ${n}`, category: "groceries" }));
  return rows;
};
const ctxOf = (rows: Transaction[], today: IsoDate = TODAY) => createContext(rows.filter((t) => t.bookingDate <= today), [checking, card], today);
/** The expected everyday spending of a day of `month` over these rows. */
const perDay = (rows: Transaction[], month = "2026-10", planned?: (t: Transaction) => boolean) => expectedEverydayRangePerDay(ctxOf(rows), month, planned).cents;

describe("the expected everyday spending of a day", () => {
  it("40 euros a day for six months is 40 euros a day, in a month of 31 days too (the 31st counts as an average day)", () => {
    expect(perDay(shopping())).toBe(4000);
  });

  it("a sofa of 1 900 euros in one month is a one-off: the figure leaves it where it was", () => {
    const sofa = tx({ bookingDate: "2026-07-14", amountCents: -190_000, merchant: "Huonekaluliike", category: "home" });
    expect(perDay([...shopping(), sofa])).toBe(4000);
  });

  it("the rows of a bill series are in no day", () => {
    const rent = ["2026-07-05", "2026-08-05", "2026-09-05"].map((bookingDate) => tx({ bookingDate, amountCents: -90_000, merchant: "Vuokranantaja Oy", category: "housing" }));
    const ctx = ctxOf([...shopping(), ...rent]);
    expect(rent.every((t) => ctx.fixedIds.has(t.id))).toBe(true);
    expect(perDay([...shopping(), ...rent])).toBe(4000);
  });

  it("a refund lowers its day, and money in that is no refund is in none", () => {
    const refund = tx({ bookingDate: "2026-09-10", amountCents: 1500, merchant: "Kauppa acc-1 193", category: "groceries" });
    const pay = tx({ bookingDate: "2026-09-10", amountCents: 300_000, merchant: "Esimerkki Oy", category: "salary" });
    // one base month in six has 15 euros less over its 30 days: its daily rate is 3 950
    expect(perDay([...shopping(), refund, pay])).toBe(Math.round((5 * 4000 + 3950) / 6));
  });

  it("the debt part of a row of a loan the calendar walks by its plan is no everyday spending", () => {
    const repayment = tx({ bookingDate: "2026-09-10", amountCents: -12_000, merchant: "Pankki Laina", category: "loans" });
    const planned = (t: { merchant: string }) => t.merchant === "Pankki Laina";
    expect(perDay([...shopping(), repayment], "2026-10", planned)).toBe(4000);
  });

  it("a lone repayment of a loan with no plan row stays in everyday spending", () => {
    const repayment = tx({ bookingDate: "2026-09-10", amountCents: -12_000, merchant: "Pankki Laina", category: "loans" });
    const planned = (t: { merchant: string }) => t.merchant === "Muu Laina";
    const expected = Math.round((6 * 4000 + 12_000 / 30) / 6);
    expect(perDay([...shopping(), repayment], "2026-10", planned)).toBe(expected);
    expect(perDay([...shopping(), repayment])).toBe(expected);
  });

  it("a row pays a planned loan only through the key of a saved loan that has a plan", () => {
    const key = seriesId({ direction: "out", accountId: "acc-1", merchant: "Pankki Laina", product: 12_000 });
    const loan: Loan = {
      id: "loan-1", name: "Laina", lender: "ESIMERKKIPANKKI", kind: "consumer", grantedCents: null, balanceCents: 1_000_000, balanceDate: "2026-10-01", rateBp: null,
      reference: null, marginBp: null, repayment: "annuity", intervalMonths: 1, paymentCents: null, endDate: null, limitCents: null, seriesKey: key,
    };
    const repayment = tx({ accountId: "acc-1", bookingDate: "2026-09-10", amountCents: -12_000, merchant: "Pankki Laina", category: "loans" });
    const other = tx({ accountId: "acc-1", bookingDate: "2026-09-10", amountCents: -12_000, merchant: "Perintä Oy", category: "loans" });
    // an extra repayment to the same lender, off the plan's payment, has no plan row and stays in the everyday spending
    const extra = tx({ accountId: "acc-1", bookingDate: "2026-09-20", amountCents: -50_000, merchant: "Pankki Laina", category: "loans" });
    expect(plannedLoanRow({ ...NO_INPUTS, loans: [loan] })(repayment)).toBe(true);
    expect(plannedLoanRow({ ...NO_INPUTS, loans: [loan] })(other)).toBe(false);
    expect(plannedLoanRow({ ...NO_INPUTS, loans: [loan] })(extra)).toBe(false);
    expect(plannedLoanRow({ ...NO_INPUTS, loans: [{ ...loan, kind: "credit_line" }] })(repayment)).toBe(false);
    expect(plannedLoanRow(NO_INPUTS)(repayment)).toBe(false);
  });

  it("is the mean of the base months", () => {
    const steps = shopping().map((t) => ({ ...t, amountCents: t.bookingDate < "2026-07-01" ? -3000 : -5000 }));
    expect(perDay(steps)).toBe(4000);
  });

  it("under three complete months there is no figure", () => {
    const rows = [...shopping()].filter((t) => t.bookingDate >= "2026-08-01");
    expect(perDay(rows)).toBe(0);
  });
});

describe("the everyday spending where a card's purchases are only a bill", () => {
  /** A card never connected: its bill of each month, a sum that differs every month so no fixed amount, is paid from the checking account on the 9th. */
  const billOf = (month: string) => 30_000 + 1000 * Number(month.slice(5, 7));
  const billed = (): Transaction[] => [
    ...shopping(),
    ...["2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"].map((m) =>
      tx({ accountId: "acc-1", bookingDate: `${m}-09`, amountCents: -billOf(m), merchant: "Esimerkkipankki", counterparty: "Esimerkkipankki", category: "card_bill" }),
    ),
  ];

  it("has a figure from the month's total: each bill is spread over the days of its month, and the shop's days stay as they were", () => {
    const ctx = ctxOf(billed());
    const figure = expectedFor(ctx, "2026-10")!;
    expect(coversCategories(figure)).toBe(false);
    expect(usualGap(ctx, "2026-10")).toBe("cards");
    const perMonth = figure.months.map((m) => 4000 + billOf(m) / daysInMonth(m));
    const mean = perMonth.reduce((n, v) => n + v, 0) / perMonth.length;
    expect(Math.abs(expectedEverydayRangePerDay(ctx, "2026-10").cents - mean)).toBeLessThanOrEqual(1);
    expect(expectedEverydayRangePerDay(ctx, "2026-10").cents).toBeGreaterThan(4000);
  });

  it("spreads a bill only in a month where the card it names has no rows: the card's rows are its purchases there", () => {
    // the card was connected on 12.6., the checking account paid its bills before: the one of 9.7. pays purchases that are its rows from 12.6. on
    const named: Account = { ...card, bank: "Esimerkkipankki" };
    const rows = [...shopping(), ...shopping(2000, "card").filter((t) => t.bookingDate >= "2026-06-12")];
    const bills = ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07"].map((m) => tx({ accountId: "acc-1", bookingDate: `${m}-09`, amountCents: -billOf(m), merchant: "Esimerkkipankki", counterparty: "Esimerkkipankki", category: "card_bill" }));
    const julyBill = bills.at(-1)!;
    const figureOf = (list: Transaction[]) => expectedEverydayRangePerDay(createContext(list, [checking, named], TODAY), "2026-10").cents;
    expect(expectedFor(createContext([...rows, ...bills], [checking, named], TODAY), "2026-10")!.months).toContain("2026-07");
    // the bill of 9.7. is not spread: without it the figure is the same
    expect(figureOf([...rows, ...bills])).toBe(figureOf([...rows, ...bills.filter((b) => b !== julyBill)]));
  });

  it("leaves the months of a bill only out of the rate once two months have the card's rows: a bill runs above what was bought", () => {
    const named: Account = { ...card, bank: "Esimerkkipankki" };
    const rows = [...shopping(), ...shopping(2000, "card").filter((t) => t.bookingDate >= "2026-08-01")];
    const bills = ["2026-03", "2026-04", "2026-05", "2026-06", "2026-07"].map((m) => tx({ accountId: "acc-1", bookingDate: `${m}-09`, amountCents: -billOf(m), merchant: "Esimerkkipankki", counterparty: "Esimerkkipankki", category: "card_bill" }));
    const ctx = createContext([...rows, ...bills], [checking, named], TODAY);
    expect(expectedFor(ctx, "2026-10")!.months).toContain("2026-05");
    expect(expectedEverydayRangePerDay(ctx, "2026-10").cents).toBe(6000);
  });
});
