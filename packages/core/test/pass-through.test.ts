/** Money that only passes through the household, one contract under two payee names, and a co-holder's own moves. */
import { describe, expect, it } from "vitest";
import { normalizeMerchant } from "../src/merchant.ts";
import { enrichIsland, enrichTransactions } from "../src/pipeline.ts";
import { detectRecurring } from "../src/recurring.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

/** A Finnish account number made up here, with the check digits its fourteen digits give. */
const madeUp = (digits: string) => `FI${String(98n - (BigInt(`${digits}151800`) % 97n)).padStart(2, "0")}${digits}`;
const OTHER_IBAN = madeUp("10171000000122");
const checking: Account = { id: "acc-1", name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking", holder: "MEIKÄLÄINEN MATTI" };
const joint: Account = { id: "acc-2", name: "Yhteinen", iban: madeUp("50001510000023"), currency: "EUR", type: "savings", holder: "MEIKÄLÄINEN MATTI, MEIKÄLÄINEN MAIJA" };
const LENDER_IBAN = madeUp("30520200360801");
type Extra = Partial<Pick<Transaction, "counterpartyIban" | "reference" | "accountId" | "bankTxnCode" | "mcc">>;
const row = (id: string, bookingDate: string, euros: number, counterparty: string, description: string | null = null, extra: Extra = {}): Transaction =>
  tx({ id, bookingDate, amountCents: Math.round(euros * 100), merchant: normalizeMerchant(counterparty, description), counterparty, description, reference: null, ...extra });
const run = (rows: Transaction[], accounts: Account[] = [checking]) => {
  const changed = new Map(enrichTransactions(rows, accounts, [], new Map()).map((t) => [t.id, t]));
  return Object.fromEntries(rows.map((t) => [t.id, (changed.get(t.id) ?? t).category]));
};
const invoice = (id: string, day: string, euros: number, payee: string, reference: string) => row(id, day, -euros, payee, null, { counterpartyIban: LENDER_IBAN, reference });

describe("a bill someone else pays through the household", () => {
  const months = ["03", "04", "05", "06"];
  // the shop's name on the first invoices, the finance company's on the later ones: the same account and reference
  const instalments = months.map((m, i) => invoice(`out${m}`, `2026-${m}-16`, 35.5, i < 2 ? "KODINKONE ILO" : "ESIMERKKI RAHOITUS OY", "10130626630"));
  const fromFriend = months.map((m, i) => row(`in${m}`, `2026-${m}-${i % 2 ? "16" : "15"}`, 35.5, "Virtanen Ville", "Soundbar", { counterpartyIban: OTHER_IBAN }));

  it("is neither income nor spending when the sums meet to the cent in three months or more", () => {
    const by = run([...instalments, ...fromFriend]);
    expect(Object.values(by)).toEqual(Array(8).fill("pass_through"));
  });

  it("two months of a small sum are no run, and the instalment under the shop's name is still a debt payment", () => {
    const by = run([...instalments, ...fromFriend.slice(0, 2)]);
    expect([by.in03, by.in04]).toEqual(["p2p_in", "p2p_in"]);
    expect([by.out03, by.out04, by.out05, by.out06]).toEqual(["loans", "loans", "loans", "loans"]);
  });

  it("another contract of the lender's account keeps the shop's name to its end and is a debt payment too; a shop with an account of its own is not", () => {
    const by = run([
      ...instalments,
      invoice("other1", "2026-03-20", 52.82, "KODINKONE ILO", "20240883"),
      row("shop", "2026-03-21", -52.82, "KODINKONE ILO", null, { counterpartyIban: "FI1410093000123458", reference: "5550" }),
      row("card", "2026-03-22", -30, "KODINKONE ILO", "KORTTIOSTO"),
    ]);
    expect([by.other1, by.card]).toEqual(["loans", "home"]);
    expect(by.shop).not.toBe("loans");
  });
});

describe("a sum in and the same sum out between two outside parties", () => {
  it("a marketplace pays a sale out and it goes on to a person the same day; a purchase a relative pays back the same day", () => {
    const by = run([
      row("sale", "2026-10-27", 637.01, "Kauppapaikka Oy", "Ilmoituksen tunnus 311"),
      row("on", "2026-10-27", -637.01, "Meikäläinen Jussi", "Mobiilimaksu", { counterpartyIban: OTHER_IBAN }),
      // on another account than the money back: on the same one it is a bill paid back whole (returns)
      row("tool", "2026-09-21", -280, "TYÖKALU ILO OY", "KORTTIOSTO", { accountId: "acc-3" }),
      row("back", "2026-09-21", 280, "Meikäläinen Jussi", "Siirto-maksu"),
    ]);
    expect(by).toEqual({ sale: "pass_through", on: "pass_through", tool: "pass_through", back: "pass_through" });
  });

  it("stays as it was when the pair is not the only one, the sum is round and a day apart, or the money is from a holder of the accounts", () => {
    const two = run([row("a", "2026-09-21", -75.4, "TYÖKALU ILO OY", "KORTTIOSTO"), row("b", "2026-09-22", -75.4, "RAUTA ESIMERKKI OY", "KORTTIOSTO"), row("in", "2026-09-22", 75.4, "Virtanen Ville", "Siirto-maksu")]);
    expect(two.in).not.toBe("pass_through");
    const round = run([row("a", "2026-09-21", -300, "TYÖKALU ILO OY", "KORTTIOSTO"), row("in", "2026-09-22", 300, "Virtanen Ville", "Siirto-maksu")]);
    expect(round.in).not.toBe("pass_through");
    const partner = run([row("a", "2026-09-21", -280.5, "TYÖKALU ILO OY", "KORTTIOSTO", { accountId: "acc-2" }), row("in", "2026-09-21", 280.5, "MEIKÄLÄINEN MAIJA", null, { accountId: "acc-2", counterpartyIban: OTHER_IBAN })], [checking, joint]);
    expect(partner.in).not.toBe("pass_through");
  });

  it("a category set by hand on a row with the opposite sum near it outside the merchant ends in the full run, with none it does not", () => {
    const tool = row("tool", "2026-09-21", -280, "TYÖKALU ILO OY", "KORTTIOSTO");
    const stored = { ...tool, ...enrichTransactions([tool], [checking], [], new Map())[0] };
    const island = (outsideSums: { amountCents: number; bookingDate: string }[]) =>
      enrichIsland({ rows: [{ ...stored, category: "home", categorySource: "user" }], before: new Map([[stored.id, { category: stored.category, categorySource: stored.categorySource }]]), accounts: [checking], rules: [], oldRules: [], industries: new Map(), outsideMatches: [], outsideSums });
    expect(island([{ amountCents: 28_000, bookingDate: "2026-09-22" }]).ok).toBe(false);
    expect(island([{ amountCents: 28_000, bookingDate: "2026-10-22" }]).ok).toBe(true);
  });
});

describe("a holder of a joint account moving money of their own", () => {
  it("out of it is a transfer and no saving of the user's; money in is from a person, and a payment with a reference is a bill", () => {
    const by = run(
      [
        row("out", "2026-05-04", -150, "MEIKÄLÄINEN MAIJA", "Oma siirto", { accountId: "acc-2", counterpartyIban: OTHER_IBAN }),
        row("in", "2026-05-11", 400, "MEIKÄLÄINEN MAIJA", "Oma siirto", { accountId: "acc-2", counterpartyIban: OTHER_IBAN }),
        row("bill", "2026-05-12", -60, "MEIKÄLÄINEN MAIJA", "Lasku", { accountId: "acc-2", counterpartyIban: OTHER_IBAN, reference: "1232" }),
      ],
      [checking, joint],
    );
    expect([by.out, by.in]).toEqual(["transfer", "p2p_in"]);
    expect(by.bill).not.toBe("transfer");
  });
});

describe("a benefit wallet", () => {
  it("has one clean name under every company name, and its top-ups are no series", () => {
    expect(["Paytrail Oyj Epassi", "EPASSI PAYMENTS OY", "Smartum Oy", "Edenred Finland Oy"].map((name) => normalizeMerchant(name, null))).toEqual(["Epassi", "Epassi", "Smartum", "Edenred"]);
    const topUps = ["06", "07", "08", "09", "10"].map((m) => row(`e${m}`, `2026-${m}-05`, -20, "Paytrail Oyj Epassi"));
    expect(detectRecurring(topUps, "2026-10-20")).toEqual([]);
    expect(detectRecurring(topUps.map((t) => ({ ...t, merchant: "Kuntosali Ilo" })), "2026-10-20")).toHaveLength(1);
  });
});
