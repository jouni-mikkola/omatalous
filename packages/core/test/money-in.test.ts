/**
 * Money in on a spending category (`moneyIn`): it lowers spending only as a refund of what its payer was paid in the
 * 120 days before it, or in the category the user put it in by hand. Anything else is income, so no month's spending
 * falls because money came in, and the categories of a month always add up to its spending.
 */
import { describe, expect, it } from "vitest";
import { moneyIn } from "../src/analysis/money-in.ts";
import { normalizeIban } from "../src/transfers.ts";
import { randomHistory, rng } from "./gen.ts";
import { moneyInReference } from "./money-in-reference.ts";
import { goldenHouseholds } from "../../../tools/findings/golden.ts";
import type { Household } from "../../../tools/findings/households.ts";
import { applyUse } from "../src/account-use.ts";
import { type AnalysisContext, createContext, createContextPausing, inDays } from "../src/analysis/context.ts";
import { categoryTotals } from "../src/analysis/category-totals.ts";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { buildQuestions } from "../src/analysis/questions.ts";
import { totalsOf } from "../src/analysis/flows.ts";
import { incomeTypes } from "../src/analysis/income.ts";
import { toDayRange } from "../src/analysis/period.ts";
import { earnedIncome } from "../src/analysis/usual.ts";
import { addDays, addMonths, daysInMonth, monthOf } from "../src/dates.ts";
import { enrichTransactions } from "../src/pipeline.ts";
import { REFUND_WINDOW_DAYS } from "../src/returns.ts";
import { type Account, NO_INPUTS, type Part, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const card: Account = { id: "acc-2", name: "Luottokortti", iban: null, currency: "EUR", type: "credit_card" };
const TODAY = "2026-11-10";
const SEPTEMBER = { from: "2026-09-01", to: "2026-09-30" };
const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };
const HALF: Part = { from: 0, to: 1, of: 2 };

const SHOP = "Esimerkkikauppa Oy";
const CLOTHES = "Esimerkkivaate Oy";
const INSURER = "Esimerkkivakuutus Oy";
const MATTI = "Matti Meikalainen";
const MAIJA = "Maija Meikalainen";

const cents = (euros: number) => Math.round(euros * 100);
const paid = (bookingDate: string, euros: number, merchant: string, category: string, extra: Partial<Transaction> = {}) =>
  tx({ bookingDate, amountCents: -cents(euros), merchant, category, categorySource: "rule", ...extra });
const got = (bookingDate: string, euros: number, merchant: string, category: string, extra: Partial<Transaction> = {}) =>
  tx({ bookingDate, amountCents: cents(euros), merchant, category, categorySource: "rule", ...extra });
const salary = (bookingDate: string) => got(bookingDate, 3000, "ESIMERKKI OY", "salary");

const contextOf = (rows: readonly Transaction[], accounts: readonly Account[] = [checking]) => createContext(rows, accounts, TODAY);
/** The month as the first page tells it: "Menot", "Tulot" and the rows of "Menot kategorioittain". */
function monthOn(ctx: AnalysisContext, range = OCTOBER) {
  const d = buildDashboard(ctx, range);
  return {
    spent: d.totals.expenseCents,
    income: d.totals.incomeCents,
    rows: Object.fromEntries(d.categories.map((c) => [c.category, c.cents])),
    listed: d.categories.reduce((sum, c) => sum + c.cents, 0),
    curve: d.pace.current.filter((v): v is number => v !== null),
  };
}
const typeOf = (ctx: AnalysisContext, t: Transaction) => incomeTypes(ctx.txs).get(t.id);
const wholeMonth = (month: string) => ({ from: `${month}-01`, to: `${month}-${daysInMonth(month)}` });

describe("the month of the owner's case, in made-up figures", () => {
  // October: 1 173,00 spent on three things, and an insurer's compensation of 744,00 that the categoriser put in Terveys
  const claim = got("2026-10-08", 744, INSURER, "health");
  // September: 403,00 spent, 50,00 of it sent to a person, and another person paid in 550,00
  const fromPerson = got("2026-09-08", 550, MAIJA, "p2p");
  const ctx = contextOf([
    salary("2026-09-05"),
    paid("2026-09-03", 353, SHOP, "groceries"),
    paid("2026-09-04", 50, MATTI, "p2p"),
    fromPerson,
    salary("2026-10-05"),
    paid("2026-10-02", 640, "Asunto Oy Esimerkki", "housing"),
    paid("2026-10-06", 412.5, SHOP, "groceries"),
    paid("2026-10-09", 120.5, "Esimerkkiasema Oy", "car"),
    claim,
  ]);

  it("Menot is 1 173,00 and the rows under it add up to it: the compensation is income, not spending below zero", () => {
    const october = monthOn(ctx);
    expect(october.spent).toBe(117_300);
    expect(october.listed).toBe(117_300);
    expect(october.rows).toEqual({ housing: 64_000, groceries: 41_250, car: 12_050 });
    expect(october.income).toBe(300_000 + 74_400);
    // the type the income report has for compensations and refunds
    expect(typeOf(ctx, claim)).toBe("refunds");
    expect(Math.min(...october.curve)).toBeGreaterThanOrEqual(0);
    expect(october.curve.at(-1)).toBe(117_300);
  });

  it("the month before is 403,00, not 147,00 below zero: money from a person is not set against Maksut yksityishenkilöille", () => {
    const september = monthOn(ctx, SEPTEMBER);
    expect(september.spent).toBe(40_300);
    expect(september.rows).toEqual({ groceries: 35_300, p2p: 5_000 });
    expect(september.income).toBe(300_000 + 55_000);
    expect(typeOf(ctx, fromPerson)).toBe("persons");
  });


  it("neither is earned income: the usual income of the months is the salary alone", () => {
    expect(earnedIncome(ctx, "2026-09")).toBe(300_000);
  });
});

describe("a refund", () => {
  const groceries = paid("2026-10-20", 200, SHOP, "groceries");

  it("from a shop paid 40 days earlier lowers that shop's category in the month it arrives, as a row with its minus", () => {
    const bought = paid("2026-09-01", 89.9, CLOTHES, "shopping");
    const ctx = contextOf([bought, got("2026-10-11", 89.9, CLOTHES, "shopping"), groceries]);
    const october = monthOn(ctx);
    expect(october.rows).toEqual({ groceries: 20_000, shopping: -8_990 });
    expect(october.spent).toBe(20_000 - 8_990);
    expect(october.listed).toBe(october.spent);
    expect(october.income).toBe(0);
    expect(monthOn(ctx, SEPTEMBER).spent).toBe(8_990);
    // the purchase came back whole
    expect(ctx.txs.find((t) => t.id === bought.id)!.refunded).toBe(8_990);
  });

  it("comes within the 120 days the categoriser pairs a shop's refund in: on the 121st day the money is income", () => {
    expect(REFUND_WINDOW_DAYS).toBe(120);
    const after = (day: string) => {
      const back = got(day, 89.9, CLOTHES, "shopping");
      const ctx = contextOf([paid("2026-06-13", 89.9, CLOTHES, "shopping"), back, groceries]);
      return { spent: monthOn(ctx).spent, type: typeOf(ctx, back) };
    };
    expect(after("2026-10-11")).toEqual({ spent: 20_000 - 8_990, type: undefined });
    expect(after("2026-10-12")).toEqual({ spent: 20_000, type: "refunds" });
  });

  it("is not larger than what the payee was paid in those days: a cent more is income", () => {
    const of = (euros: number) => {
      const back = got("2026-10-11", euros, CLOTHES, "shopping");
      const ctx = contextOf([paid("2026-10-01", 50, CLOTHES, "shopping"), back, groceries]);
      return { spent: monthOn(ctx).spent, income: monthOn(ctx).income, type: typeOf(ctx, back) };
    };
    expect(of(50)).toEqual({ spent: 20_000, income: 0, type: undefined });
    expect(of(50.01)).toEqual({ spent: 25_000, income: 5_001, type: "refunds" });
  });

  it("is counted against what is left of the payments: the same 50,00 comes back once", () => {
    const [first, second] = [got("2026-10-11", 30, CLOTHES, "shopping"), got("2026-10-12", 30, CLOTHES, "shopping")];
    const ctx = contextOf([paid("2026-10-01", 50, CLOTHES, "shopping"), first, second]);
    expect(monthOn(ctx)).toMatchObject({ spent: 2_000, income: 3_000, rows: { shopping: 2_000 } });
    expect([typeOf(ctx, first), typeOf(ctx, second)]).toEqual([undefined, "refunds"]);
  });

  it("may take back several payments to the payee, and each of them says how much of it came back", () => {
    const [a, b] = [paid("2026-10-01", 30, CLOTHES, "shopping"), paid("2026-10-03", 45, CLOTHES, "shopping")];
    const ctx = contextOf([a, b, got("2026-10-11", 60, CLOTHES, "shopping")]);
    expect(monthOn(ctx)).toMatchObject({ spent: 1_500, income: 0 });
    // the later payment first, the rest from the one before it
    expect([a, b].map((p) => ctx.txs.find((t) => t.id === p.id)!.refunded)).toEqual([1_500, 4_500]);
  });

  it("lowers the category of the payments, whatever category the row itself was put in", () => {
    const ctx = contextOf([paid("2026-10-01", 300, INSURER, "insurance"), got("2026-10-11", 80, INSURER, "health"), paid("2026-10-12", 25, "Esimerkkiapteekki Oy", "health")]);
    expect(monthOn(ctx).rows).toEqual({ insurance: 22_000, health: 2_500 });
  });

  it("is told by the payee, on whichever account of the view the money moved", () => {
    const ctx = contextOf([paid("2026-10-01", 89.9, CLOTHES, "shopping", { accountId: card.id }), got("2026-10-11", 89.9, CLOTHES, "shopping")], [checking, card]);
    expect(monthOn(ctx)).toMatchObject({ spent: 0, income: 0 });
  });

  it("takes back a loan payment too, and money from a lender that was paid nothing is income", () => {
    const back = got("2026-10-11", 120, "Esimerkkipankki Oyj", "loans");
    const ctx = contextOf([paid("2026-10-05", 400, "Esimerkkipankki Oyj", "loans"), back]);
    expect(monthOn(ctx)).toMatchObject({ spent: 28_000, income: 0, rows: { loans: 28_000 } });
    const alone = contextOf([back, groceries]);
    expect(monthOn(alone)).toMatchObject({ spent: 20_000, income: 12_000 });
    expect(typeOf(alone, back)).toBe("refunds");
  });

  describe("that the categoriser paired by its word (HYVITYS)", () => {
    const PAIRED = { categorySource: "match", description: "HYVITYS" } as const;
    /** What `moneyIn` answers for `back` on the context's rows, the row read as money in on its category again (the context made income of a null). */
    const answer = (ctx: AnalysisContext, back: Transaction) =>
      moneyIn(ctx.txs.map((t) => (t.id === back.id ? { ...t, spend: -t.amountCents } : { ...t })), new Set(), TODAY).get(back.id);

    it("larger than what is left of the payee's payments is income (Hyvitykset): 500,00 does not come off a purchase of 20,00", () => {
      const bought = paid("2026-10-02", 20, CLOTHES, "shopping");
      const back = got("2026-10-11", 500, CLOTHES, "shopping", PAIRED);
      const ctx = contextOf([bought, back, groceries]);
      expect(answer(ctx, back)).toBeNull();
      expect(monthOn(ctx)).toMatchObject({ spent: 22_000, listed: 22_000, income: 50_000, rows: { groceries: 20_000, shopping: 2_000 } });
      expect(typeOf(ctx, back)).toBe("refunds");
      expect(ctx.txs.find((t) => t.id === bought.id)!.refunded).toBe(0);
    });

    it("at or under what is left lowers the category of the payments as before, and a cent more is income", () => {
      const of = (euros: number) => {
        const back = got("2026-10-11", euros, CLOTHES, "shopping", PAIRED);
        const ctx = contextOf([paid("2026-10-01", 30, CLOTHES, "shopping"), paid("2026-10-03", 45, CLOTHES, "shopping"), back]);
        return { spent: monthOn(ctx).spent, income: monthOn(ctx).income, type: typeOf(ctx, back) };
      };
      expect(of(60)).toEqual({ spent: 1_500, income: 0, type: undefined });
      expect(of(75)).toEqual({ spent: 0, income: 0, type: undefined });
      expect(of(75.01)).toEqual({ spent: 7_500, income: 7_501, type: "refunds" });
    });

    it("the same 500,00 on a category the user set by hand lowers that category as before", () => {
      const back = got("2026-10-11", 500, CLOTHES, "shopping", { categorySource: "user", description: "HYVITYS" });
      const ctx = contextOf([paid("2026-10-02", 20, CLOTHES, "shopping"), back, groceries]);
      expect(answer(ctx, back)).toEqual([]);
      expect(monthOn(ctx)).toMatchObject({ spent: 22_000 - 50_000, income: 0, rows: { groceries: 20_000, shopping: 2_000 - 50_000 } });
    });

    it("a contract's closing refund is not touched: it takes back more than one rent", () => {
      const rents = Array.from({ length: 14 }, (_, m) => paid(addDays("2025-06-05", 30 * m), 950, "Vuokranantaja Oy", "housing"));
      const back = got(addDays("2025-06-05", 30 * 13 + 40), 1500, "Vuokranantaja Oy", "housing", PAIRED);
      const ctx = contextOf([...rents, back]);
      expect(answer(ctx, back)).toEqual([[rents[13]!.id, 95_000], [rents[12]!.id, 55_000]]);
    });

    it("two closing refunds that together pass the contract's cost: the first nets it, the second is income", () => {
      const pays = Array.from({ length: 6 }, (_, m) => paid(addDays("2025-06-05", 30 * m), 100, "Liisinki Oy", "housing"));
      const day = addDays("2025-06-05", 150 + 2);
      const r1 = got(day, 450, "Liisinki Oy", "housing", PAIRED);
      const r2 = got(day, 450, "Liisinki Oy", "housing", PAIRED);
      const [first, second] = r1.id < r2.id ? [r1, r2] : [r2, r1];
      for (const rows of [[...pays, r1, r2], [r2, r1, ...[...pays].reverse()]]) {
        const ctx = contextOf(rows);
        const taken = [first, second].map((t) => (answer(ctx, t) ?? []).reduce((sum, [, c]) => sum + c, 0));
        expect(taken).toEqual([45_000, 0]);
        expect(taken[0]! + taken[1]!).toBeLessThanOrEqual(60_000);
        expect(answer(ctx, second)).toBeNull();
      }
    });
  });

  it("is never made of a payee without a name", () => {
    const ctx = contextOf([paid("2026-10-01", 50, "Tuntematon", "other"), got("2026-10-11", 50, "Tuntematon", "other")]);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 5_000 });
  });
});

describe("money in on a category the user set by hand", () => {
  const BY_HAND = { categorySource: "user" } as const;
  const rent = paid("2026-10-02", 640, "Asunto Oy Esimerkki", "housing");
  const food = paid("2026-10-06", 412.5, SHOP, "groceries");

  it("lowers the category it was put in, whoever paid it: a lodger's rent on Asuminen, and the same row is income when a rule put it there", () => {
    const of = (extra: Partial<Transaction>) => {
      const lodger = got("2026-10-08", 300, MAIJA, "housing", extra);
      const ctx = contextOf([rent, food, lodger]);
      return { ...monthOn(ctx), type: typeOf(ctx, lodger) };
    };
    const byHand = of(BY_HAND);
    expect(byHand.rows).toEqual({ housing: 34_000, groceries: 41_250 });
    expect(byHand).toMatchObject({ spent: 75_250, listed: 75_250, income: 0, type: undefined });
    expect(of({})).toMatchObject({ spent: 105_250, listed: 105_250, income: 30_000, type: "refunds", rows: { housing: 64_000, groceries: 41_250 } });
  });

  it("whatever the days: the payee was paid 200 days before, and the category below zero is a row that Menot counts", () => {
    const back = got("2026-10-11", 89.9, CLOTHES, "shopping", BY_HAND);
    const ctx = contextOf([paid("2026-03-25", 89.9, CLOTHES, "shopping"), back, food]);
    expect(monthOn(ctx)).toMatchObject({ rows: { groceries: 41_250, shopping: -8_990 }, spent: 41_250 - 8_990, listed: 41_250 - 8_990, income: 0 });
  });

  it("stays in the category the user chose, though the payee's payments are in another", () => {
    const premium = paid("2026-10-01", 300, INSURER, "insurance");
    const ctx = contextOf([premium, got("2026-10-11", 80, INSURER, "health", BY_HAND), paid("2026-10-12", 25, "Esimerkkiapteekki Oy", "health")]);
    expect(monthOn(ctx).rows).toEqual({ insurance: 30_000, health: -5_500 });
    expect(monthOn(ctx).listed).toBe(monthOn(ctx).spent);
    // the premium did not come back: the user said the money is about health
    expect(ctx.txs.find((t) => t.id === premium.id)!.refunded).toBe(0);
  });

  it("takes back the payee's payment of that category, so the same 50,00 does not come back twice", () => {
    const bought = paid("2026-10-01", 50, CLOTHES, "shopping");
    const [byHand, second] = [got("2026-10-11", 30, CLOTHES, "shopping", BY_HAND), got("2026-10-12", 30, CLOTHES, "shopping")];
    const ctx = contextOf([bought, byHand, second]);
    expect(monthOn(ctx)).toMatchObject({ spent: 2_000, income: 3_000, rows: { shopping: 2_000 } });
    expect(ctx.txs.find((t) => t.id === bought.id)!.refunded).toBe(3_000);
    expect([typeOf(ctx, byHand), typeOf(ctx, second)]).toEqual([undefined, "refunds"]);
  });

  it("is the user's word on Maksut yksityishenkilöille too, where a rule's row from a person is income", () => {
    const sent = paid("2026-10-04", 50, MATTI, "p2p");
    const of = (extra: Partial<Transaction>) => monthOn(contextOf([sent, got("2026-10-08", 20, MAIJA, "p2p", extra)]));
    expect(of(BY_HAND)).toMatchObject({ spent: 3_000, income: 0, rows: { p2p: 3_000 } });
    expect(of({})).toMatchObject({ spent: 5_000, income: 2_000, rows: { p2p: 5_000 } });
  });
});

/** A payment to a person, or money from one, whose counterparty is the person: the payer `netPersons` reads. */
const to = (bookingDate: string, euros: number, name: string, extra: Partial<Transaction> = {}) => paid(bookingDate, euros, name, "p2p", { counterparty: name, ...extra });
const from = (bookingDate: string, euros: number, name: string, extra: Partial<Transaction> = {}) => got(bookingDate, euros, name, "p2p_in", { counterparty: name, ...extra });
const refundedOf = (ctx: AnalysisContext, t: Transaction) => ctx.txs.find((x) => x.id === t.id)!.refunded;

describe("money from a person", () => {
  it("lowers Maksut yksityishenkilöille when the month sent as much to the same person, and Tulos stays what it was", () => {
    const back = from("2026-10-11", 30, MATTI);
    const sent = to("2026-10-04", 50, MATTI);
    const netted = contextOf([sent, back]);
    const apart = contextOf([sent, from("2026-11-02", 30, MATTI)]);
    expect(monthOn(netted)).toMatchObject({ spent: 2_000, income: 0, rows: { p2p: 2_000 } });
    expect(typeOf(netted, back)).toBeUndefined();
    expect(netted.txs.find((t) => t.id === sent.id)!.refunded).toBe(3_000);
    // the cents leave the income and the spending together: the two months together keep their Tulos
    const left = (ctx: AnalysisContext, range: { from: string; to: string }) => buildDashboard(ctx, range).totals.leftCents;
    expect(left(netted, OCTOBER)).toBe(-2_000);
    expect(left(apart, OCTOBER) + left(apart, { from: "2026-11-01", to: "2026-11-30" })).toBe(-2_000);
  });

  it("leaves the payments to other people alone", () => {
    const ctx = contextOf([to("2026-10-04", 50, MAIJA), from("2026-10-11", 30, MATTI)]);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000, rows: { p2p: 5_000 } });
  });

  it("keeps only the rest as income, as Maksut yksityishenkilöiltä, where the month sent less than came in", () => {
    const back = from("2026-10-11", 80, MATTI);
    const sent = to("2026-10-04", 50, MATTI);
    const ctx = contextOf([sent, back]);
    expect(monthOn(ctx)).toMatchObject({ spent: 0, income: 3_000, listed: 0 });
    expect(typeOf(ctx, back)).toBe("persons");
    expect(refundedOf(ctx, sent)).toBe(5_000);
    // what came in less what went out, as it was before the netting
    expect(buildDashboard(ctx, OCTOBER).totals.leftCents).toBe(3_000);
  });

  it("takes from several payments, oldest first, and stays out of another month", () => {
    const [first, second, later] = [to("2026-10-03", 20, MATTI), to("2026-10-05", 30, MATTI), to("2026-11-02", 40, MATTI)];
    const ctx = contextOf([first, second, later, from("2026-10-11", 40, MATTI)]);
    expect([refundedOf(ctx, first), refundedOf(ctx, second), refundedOf(ctx, later)]).toEqual([2_000, 2_000, 0]);
    expect(monthOn(ctx)).toMatchObject({ spent: 1_000, income: 0 });
  });

  it("shares the payments between two rows, and what the second cannot take stays income", () => {
    const [a, b] = [from("2026-10-10", 30, MATTI), from("2026-10-12", 30, MATTI)];
    const ctx = contextOf([to("2026-10-04", 50, MATTI), a, b]);
    expect(monthOn(ctx)).toMatchObject({ spent: 0, income: 1_000 });
    expect(buildDashboard(ctx, OCTOBER).totals.leftCents).toBe(1_000);
  });

  it("gives the same result in whatever order the rows come", () => {
    const rows = [to("2026-10-03", 20, MATTI), to("2026-10-05", 30, MATTI), from("2026-10-10", 30, MATTI), from("2026-10-12", 30, MATTI), from("2026-10-12", 10, MATTI)];
    const by = (list: readonly Transaction[]) => {
      const ctx = contextOf(list);
      return { month: monthOn(ctx), rows: list.map((t) => [t.id, ctx.txs.find((x) => x.id === t.id)!.flows]).sort((x, y) => (x[0]! < y[0]! ? -1 : 1)) };
    };
    expect(by([...rows].reverse())).toEqual(by(rows));
  });

  it("stays income where the user put it on Maksut yksityishenkilöiltä by hand, or answered for its payer", () => {
    const sent = to("2026-10-04", 50, MATTI);
    for (const categorySource of ["user", "payer"] as const) {
      const ctx = contextOf([sent, from("2026-10-11", 30, MATTI, { categorySource })]);
      expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
    }
  });

  it("stays income from a steady payer, whatever the month sent to them", () => {
    const rent = ["2026-08-05", "2026-09-05", "2026-10-05"].map((day) => from(day, 300, MATTI));
    const ctx = contextOf([to("2026-10-04", 50, MATTI), ...rent]);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 30_000 });
  });

  it("takes only what the refunds left of a payment: a payment that came back whole nets nothing more", () => {
    const sent = to("2026-10-04", 80, MATTI);
    const ctx = contextOf([sent, got("2026-10-06", 80, MATTI, "p2p"), from("2026-10-08", 30, MATTI)]);
    expect(refundedOf(ctx, sent)).toBe(8_000);
    expect(monthOn(ctx)).toMatchObject({ spent: 0, income: 3_000 });
  });

  it("leaves a friend's share of a bill to the question about the split", () => {
    const dinner = paid("2026-10-12", 61.8, "Ravintola Esimerkki", "restaurants");
    const share = from("2026-10-13", 30.9, MATTI);
    const ctx = contextOf([to("2026-10-04", 50, MATTI), dinner, share]);
    expect(typeOf(ctx, share)).toBe("persons");
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000 + 6_180, income: 3_090 });
  });

  it("a payment that came back still cancels: the same person, the same sum", () => {
    const sent = paid("2026-10-04", 80, MATTI, "p2p");
    const ctx = contextOf([sent, got("2026-10-06", 80, MATTI, "p2p"), paid("2026-10-07", 12, SHOP, "groceries")]);
    expect(monthOn(ctx)).toMatchObject({ spent: 1_200, income: 0, rows: { groceries: 1_200 } });
    expect(ctx.txs.find((t) => t.id === sent.id)!.refunded).toBe(8_000);
  });

  it("nets nothing for money that names nobody: unnamed wallet money in and out is no one person", () => {
    const wallet = { counterparty: null, description: "Tiedot MobilePay-sovelluksessa" };
    const [sent, back] = [paid("2026-10-04", 50, "MobilePay", "p2p", wallet), got("2026-10-11", 30, "MobilePay", "p2p_in", wallet)];
    const ctx = contextOf([sent, back]);
    expect(ctx.netted.size).toBe(0);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
  });

  it.each([["MobilePay", "Kiitos pizzasta"], ["Siirto", "Illan osuus"]])("nets nothing for a payer that is only the name of a way to pay (%s), whatever message the rows carry", (name, message) => {
    const [sent, back] = [paid("2026-10-04", 50, name, "p2p", { counterparty: name, description: message }), got("2026-10-11", 30, name, "p2p_in", { counterparty: name, description: message })];
    const ctx = contextOf([sent, back]);
    expect(ctx.netted.size).toBe(0);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
  });

  it.each([["E-LASKU", "Kuukausimaksu"], ["MOB.PAY", "Illan osuus"], ["Mobile Pay", "Kiitos"]])("nets nothing for a payer named by a way to pay that its key splits into words (%s)", (name, message) => {
    const [sent, back] = [paid("2026-10-04", 50, name, "p2p", { counterparty: name, description: message }), got("2026-10-11", 30, name, "p2p_in", { counterparty: name, description: message })];
    const ctx = contextOf([sent, back]);
    expect(ctx.netted.size).toBe(0);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
  });

  describe("an account many unrelated senders pay from", () => {
    const POOL = "FI2112345600000785";
    const [LIISA, VILLE, AINO] = ["Liisa Esimerkki", "Ville Testinen", "Aino Mallinen"];
    const viaPool = (name: string): Partial<Transaction> => ({ counterparty: name, counterpartyIban: POOL });
    const strangers = [from("2026-09-05", 20, LIISA, viaPool(LIISA)), from("2026-09-06", 20, VILLE, viaPool(VILLE)), from("2026-09-07", 20, AINO, viaPool(AINO))];

    it("is told apart by name: what one sender sent does not settle a payment to another", () => {
      const ctx = contextOf([to("2026-10-04", 50, MATTI, viaPool(MATTI)), from("2026-10-11", 30, LIISA, viaPool(LIISA)), ...strangers]);
      expect(ctx.netted.size).toBe(0);
      expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
    });

    it("still settles a payment by money from the same name", () => {
      const ctx = contextOf([to("2026-10-04", 50, MATTI, viaPool(MATTI)), from("2026-10-11", 30, MATTI, viaPool(MATTI)), ...strangers]);
      expect(ctx.netted.size).toBe(1);
      expect(monthOn(ctx)).toMatchObject({ spent: 2_000, income: 0 });
    });

    it("is one person's account while two names or fewer use it", () => {
      const ctx = contextOf([to("2026-10-04", 50, MATTI, viaPool(MATTI)), from("2026-10-11", 30, MATTI, { counterparty: "Meikalainen Matti", counterpartyIban: POOL }), strangers[0]!]);
      expect(ctx.netted.size).toBe(1);
    });

    it("counts the names of the money in alone: two senders and a payee are no pool, so the account tells the payer in the netting too", () => {
      const ctx = contextOf([to("2026-10-04", 50, MATTI, viaPool(MATTI)), from("2026-10-11", 30, LIISA, viaPool(LIISA)), strangers[1]!]);
      expect(ctx.pooled.size).toBe(0);
      expect(ctx.netted.size).toBe(1);
      expect(contextOf([to("2026-10-04", 50, MATTI, viaPool(MATTI)), ...strangers]).pooled).toEqual(new Set([POOL]));
    });
  });

  it("nets nothing for a row already on Maksut yksityishenkilöille: it is not money from a person to settle anything", () => {
    const back = got("2026-10-11", 30, MATTI, "p2p", { counterparty: MATTI });
    const ctx = contextOf([to("2026-10-04", 50, MATTI), back]);
    expect(ctx.netted.size).toBe(0);
    expect(monthOn(ctx)).toMatchObject({ spent: 5_000, income: 3_000 });
  });

  describe("the question about a payer", () => {
    const asked = (rows: readonly Transaction[]) =>
      buildQuestions(contextOf(rows), { from: "2026-10-01", to: TODAY }, { ...NO_INPUTS, payers: { memberId: "m", roles: [] } }).items.filter((i) => i.kind === "payer");

    it("is asked for a payer whose money settled payments whole, at the sum that came in", () => {
      const rows = [to("2026-10-04", 400, MATTI), from("2026-10-11", 350, MATTI)];
      expect(contextOf(rows).netted.size).toBe(1);
      expect(asked(rows)).toMatchObject([{ cents: 35_000, count: 1, options: expect.arrayContaining(["own_money"]) }]);
    });

    it("is asked for a payer whose money settled payments in part, and for the rows that settled nothing", () => {
      const rows = [to("2026-10-04", 50, MATTI), from("2026-10-11", 350, MATTI), from("2026-11-02", 30, MATTI)];
      expect(contextOf(rows).netted.size).toBe(1);
      expect(asked(rows)).toMatchObject([{ cents: 38_000, count: 2, options: expect.arrayContaining(["own_money"]) }]);
    });
  });

  it("friends' shares of a bill still lower the bill's category", () => {
    const share = (day: string, from: string) => got(day, 40, from, "restaurants", { categorySource: "match" });
    const ctx = contextOf([paid("2026-10-04", 120, "Ravintola Esimerkki", "restaurants"), share("2026-10-05", MATTI), share("2026-10-06", MAIJA)]);
    expect(monthOn(ctx)).toMatchObject({ spent: 4_000, income: 0, rows: { restaurants: 4_000 } });
  });
});

describe("a joint account at a half", () => {
  const joint: Account = { id: "joint", name: "Yhteinen tili", holder: "MEIKALAINEN MATTI, MEIKALAINEN MAIJA", iban: null, currency: "EUR", type: "checking" };
  const on = (t: Transaction) => ({ ...t, accountId: joint.id });
  const rows = [
    on(salary("2026-10-05")),
    on(paid("2026-10-02", 640.01, "Asunto Oy Esimerkki", "housing")),
    on(paid("2026-09-01", 89.9, CLOTHES, "shopping")),
    // a refund of the purchase 40 days before, a compensation and money from a person
    on(got("2026-10-11", 89.9, CLOTHES, "shopping")),
    on(got("2026-10-08", 744, INSURER, "health")),
    on(got("2026-10-09", 30, MAIJA, "p2p")),
  ];

  it("the own view is the half of Koko talous in every figure: the same rules on the part", () => {
    const whole = monthOn(contextOf(rows, [joint]));
    const own = monthOn(contextOf(applyUse(rows, [joint], new Map([[joint.id, HALF]])), [joint]));
    expect(whole).toMatchObject({ spent: 64_001 - 8_990, income: 300_000 + 74_400 + 3_000, rows: { housing: 64_001, shopping: -8_990 } });
    // the half of an odd cent is rounded once for each row, so the rows are compared one by one
    expect(own).toMatchObject({ spent: 32_001 - 4_495, income: 150_000 + 37_200 + 1_500, rows: { housing: 32_001, shopping: -4_495 } });
    expect(own.listed).toBe(own.spent);
    expect(whole.listed).toBe(whole.spent);
  });
});

describe("the rows of Menot kategorioittain add up to Menot", () => {
  /** A household's rows as the server reads them, and the same rows as a member with a half of every account sees them. */
  function views(h: Household): { view: string; ctx: AnalysisContext }[] {
    const changed = new Map(enrichTransactions(h.txs, h.accounts, h.rules, new Map()).map((t) => [t.id, t]));
    const rows = h.txs.map((t) => changed.get(t.id) ?? t);
    const halves = new Map(h.accounts.map((a) => [a.id, HALF]));
    return [
      { view: "Koko talous", ctx: createContext(rows, h.accounts, h.today) },
      { view: "own", ctx: createContext(applyUse(rows, h.accounts, halves), h.accounts, h.today) },
    ];
  }

  it.each(goldenHouseholds().map((h) => [h.name, h] as const))("%s: in both views and every month the history holds", (_name, h) => {
    for (const { view, ctx } of views(h)) {
      let months = 0;
      for (let month = monthOf(ctx.dataFrom!); month <= monthOf(ctx.today); month = addMonths(month, 1)) {
        const rows = inDays(ctx, toDayRange(wholeMonth(month)));
        const spent = totalsOf(rows.map((t) => t.flows)).expenseCents;
        const listed = categoryTotals(rows);
        expect(listed.reduce((sum, c) => sum + c.cents, 0), `${view} ${month}`).toBe(spent);
        expect(listed.every((c) => c.cents !== 0), `${view} ${month}`).toBe(true);
        months += 1;
      }
      expect(months).toBeGreaterThan(10);
      // the answer the first page reads, for the running month and the one before it
      for (const month of [monthOf(ctx.today), addMonths(monthOf(ctx.today), -1)]) {
        const d = buildDashboard(ctx, wholeMonth(month));
        expect(d.categories.reduce((sum, c) => sum + c.cents, 0), `${view} ${month}`).toBe(d.totals.expenseCents);
      }
    }
  });
});

describe("a context built in stages", () => {
  it("is the context built in one go, with turns between the stages", async () => {
    for (const seed of [3, 11]) {
      const { txs, accounts } = randomHistory(seed, 4000, { months: 24, settled: true });
      const today = "2025-10-28";
      let pauses = 0;
      const staged = await createContextPausing(async () => void pauses++, txs, accounts, today, txs.slice(0, 3000));
      expect(staged).toEqual(createContext(txs, accounts, today, txs.slice(0, 3000)));
      expect(pauses).toBeGreaterThan(5);
    }
  }, 30_000);
});

describe("a payee paid thousands of times", () => {
  const today = "2025-10-28";
  const { txs, accounts } = randomHistory(5, 2000, { months: 30, settled: true });
  const own = new Set(accounts.map((a) => normalizeIban(a.iban)).filter((x): x is string => !!x));
  const shop = (p: Partial<Transaction> & Pick<Transaction, "id" | "bookingDate" | "amountCents">): Transaction => ({
    accountId: "chk", currency: "EUR", status: "booked", counterparty: "VERKKOKAUPPA.COM", counterpartyIban: null, description: null, mcc: null,
    merchant: "Verkkokauppa.com", category: "shopping", categorySource: "rule", isTransfer: false, ...p,
  });
  /** 3000 payments and 300 refunds: in the window, by the categoriser's match, by the user's hand, and with `large` some too large for any window. */
  const history = (large: boolean) => {
    const r = rng(42);
    const rows: Transaction[] = [...txs];
    for (let i = 0; i < 3000; i++) rows.push(shop({ id: `v${i}`, bookingDate: addDays("2023-05-01", Math.floor(r() * 900)), amountCents: -(500 + Math.floor(r() * 20_000)) }));
    for (let i = 0; i < 300; i++) {
      const kind = i % 4;
      rows.push(shop({ id: `w${i}`, bookingDate: addDays("2023-06-01", Math.floor(r() * 880)), amountCents: large && kind === 1 ? 400_000 : 300 + Math.floor(r() * 9000), categorySource: kind === 2 ? "match" : kind === 3 ? "user" : "rule" }));
    }
    // a contract that ends with a refund of its last rents
    for (let m = 0; m < 14; m++) rows.push(shop({ id: `l${m}`, bookingDate: addDays("2024-01-05", 30 * m), amountCents: -95_000, merchant: "Vuokranantaja Oy", counterparty: "VUOKRANANTAJA OY", category: "housing" }));
    rows.push(shop({ id: "l-back", bookingDate: addDays("2024-01-05", 30 * 13 + 40), amountCents: 150_000, merchant: "Vuokranantaja Oy", counterparty: "VUOKRANANTAJA OY", category: "housing" }));
    const ctx = createContext(rows, accounts, today);
    // money-in lowers what is left of each payment: each reading gets rows of its own
    return () => ctx.txs.map((t) => ({ ...t }));
  };
  it("gives the answer of the old reading of the whole list, the contract and the late refunds included", () => {
    const rows = history(true);
    const live = moneyIn(rows(), own, today);
    expect(live).toEqual(moneyInReference(rows(), own, today));
    expect([...live.values()].filter((x) => x?.length).length).toBeGreaterThan(150);
    expect(live.get("l-back")?.length).toBeGreaterThan(1);
  }, 30_000);

  it("reads a refund's window with less than half the payment-day visits of the whole-list reader", () => {
    const rows = history(false);
    const counted = (read: typeof moneyIn) => {
      let visits = 0;
      const input = rows().map((t) => t.amountCents >= 0 ? t : {
        ...t,
        get day() {
          visits++;
          return t.day;
        },
      });
      return { result: read(input, own, today), visits };
    };
    // pairedReturns uses bookingDate, so counting payment-day reads isolates the window work without
    // subtracting unrelated timings. The index's sort and binary search count too, even under machine load.
    const live = counted(moneyIn);
    const old = counted(moneyInReference);
    expect(live.result).toEqual(old.result);
    expect(live.visits).toBeGreaterThan(0);
    expect(old.visits, "the reference reads all 3000 payments for each of the 300 refunds").toBeGreaterThanOrEqual(3000 * 300);
    expect(live.visits).toBeLessThan(old.visits / 2);
  }, 30_000);
});
