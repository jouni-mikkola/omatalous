/** A payment to a person who also sends the household money is money between people, a guess, and not a second question. */
import { describe, expect, it } from "vitest";
import { normalizeMerchant } from "../src/merchant.ts";
import { enrichTransactions } from "../src/pipeline.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const row = (id: string, bookingDate: string, amountCents: number, counterparty: string, description: string | null = null): Transaction =>
  tx({ id, bookingDate, amountCents, merchant: normalizeMerchant(counterparty, description), counterparty, description });
const run = (rows: Transaction[]) => {
  const changed = new Map(enrichTransactions(rows, [checking], [], new Map()).map((t) => [t.id, t]));
  return Object.fromEntries(rows.map((t) => [t.id, [(changed.get(t.id) ?? t).category, (changed.get(t.id) ?? t).categorySource]]));
};
// the person sends money through the wallet under their name, written the other way round
const fromMatti = row("in", "2026-05-02", 4_500, "MEIKÄLÄINEN MATTI", "MobilePay");

describe("a payment to a person", () => {
  it("is Maksut yksityishenkilöille as a guess when the same person has sent money, however the bank orders the name", () => {
    const by = run([fromMatti, row("out", "2026-06-10", -10_000, "Matti Meikäläinen"), row("other", "2026-06-11", -10_000, "Maija Esimerkki")]);
    expect(by.in).toEqual(["p2p_in", "rule"]);
    expect(by.out).toEqual(["p2p", "guess"]);
    // a person who has sent nothing is still unknown
    expect(by.other).toEqual(["other", "default"]);
  });

  it("stays to be asked about when it is the same sum month after month, and a company of the person's name is no person", () => {
    const rent = ["03", "04", "05"].map((m) => row(`rent${m}`, `2026-${m}-03`, -65_000, "Matti Meikäläinen"));
    const by = run([fromMatti, ...rent, row("firm", "2026-06-10", -10_000, "Matti Meikäläinen Oy")]);
    expect([by.rent03, by.rent04, by.rent05]).toEqual([["other", "default"], ["other", "default"], ["other", "default"]]);
    expect(by.firm![1]).not.toBe("guess");
  });
});
