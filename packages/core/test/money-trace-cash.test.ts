/** Whose money a cash deposit on a joint account was: the card it was made with, or a cash withdrawal of one member's before it. */
import { describe, expect, it } from "vitest";
import { joinCopies, type Payers, traceRows } from "../src/money-trace-rows.ts";
import { nameOf } from "../src/person-names.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const AINO = "u:u-aino";
const VILLE = "u:u-ville";
const POOL = "FI0000000011";
const AINO_OWN = "FI0000000021";
const VILLE_OWN = "FI0000000022";

const account = (id: string, iban: string | null): Account => ({ id, name: id, iban, currency: "EUR", type: "checking" });
const payers = (others: Transaction[]): Payers => ({
  accounts: [account("pool", POOL), account("aino-own", AINO_OWN), account("ville-own", VILLE_OWN)],
  others,
  alone: new Map([
    [AINO_OWN, AINO],
    [VILLE_OWN, VILLE],
  ]),
  pools: new Set([POOL]),
  names: [
    { owner: AINO, name: nameOf("KORHONEN AINO") },
    { owner: VILLE, name: nameOf("LAHTINEN VILLE") },
  ],
});

const deposit = (id: string, date: string, cents: number, over: Partial<Transaction> = {}) => tx({ id, accountId: "pool", bookingDate: date, amountCents: cents, description: "00100 ESIMERKKITIE 1 HELSINKI", category: "cash", ...over });
const out = (id: string, date: string, cents: number, who: "aino-own" | "ville-own", over: Partial<Transaction> = {}) => tx({ id, accountId: who, bookingDate: date, amountCents: -cents, category: "cash", ...over });
const read = (rows: Transaction[], others: Transaction[]) => traceRows(joinCopies([{ accountId: "pool", rows }]), payers(others));

describe("a cash deposit on a joint account", () => {
  it("is the money of the member whose card made it", () => {
    const others = [tx({ id: "p1", accountId: "aino-own", bookingDate: "2026-01-02", amountCents: -2500, category: "shopping", payingCard: "1111" })];
    const [row] = read([deposit("d1", "2026-02-01", 20000, { payingCard: "1111" })], others);
    expect(row!.from).toEqual({ owner: AINO, kind: "own" });
  });

  it("tells nothing when the card pays from the accounts of two members, or from none", () => {
    const both = [tx({ id: "p1", accountId: "aino-own", bookingDate: "2026-01-02", amountCents: -2500, payingCard: "1111" }), tx({ id: "p2", accountId: "ville-own", bookingDate: "2026-01-03", amountCents: -2500, payingCard: "1111" })];
    expect(read([deposit("d1", "2026-02-01", 20000, { payingCard: "1111" })], both)[0]!.from).toBeUndefined();
    expect(read([deposit("d1", "2026-02-01", 20000, { payingCard: "2222" })], both)[0]!.from).toBeUndefined();
  });

  it("is the money of a member who took at least that sum in cash in the 30 days before", () => {
    const others = [out("w1", "2026-01-10", 20000, "ville-own")];
    expect(read([deposit("d1", "2026-02-01", 20000)], others)[0]!.from).toEqual({ owner: VILLE, kind: "own" });
    expect(read([deposit("d1", "2026-02-01", 15000)], others)[0]!.from).toEqual({ owner: VILLE, kind: "own" });
    // a larger deposit than any withdrawal, or one more than 30 days later, is covered by none
    expect(read([deposit("d1", "2026-02-01", 25000)], others)[0]!.from).toBeUndefined();
    expect(read([deposit("d1", "2026-02-10", 20000)], others)[0]!.from).toBeUndefined();
  });

  it("uses a withdrawal once, and tells nothing when two members' withdrawals both cover it", () => {
    const one = [out("w1", "2026-01-25", 20000, "ville-own")];
    const [first, second] = read([deposit("d1", "2026-02-01", 20000), deposit("d2", "2026-02-02", 20000)], one);
    expect([first!.from, second!.from]).toEqual([{ owner: VILLE, kind: "own" }, undefined]);
    const two = [out("w1", "2026-01-25", 20000, "ville-own"), out("w2", "2026-01-26", 20000, "aino-own")];
    expect(read([deposit("d1", "2026-02-01", 20000)], two)[0]!.from).toBeUndefined();
  });

  it("is read from a deposit only: a transfer with an IBAN and money categorised otherwise are left to their own rules", () => {
    const others = [out("w1", "2026-01-25", 20000, "ville-own")];
    const [viaIban, other] = read([deposit("d1", "2026-02-01", 20000, { counterpartyIban: "FI9999999999" }), deposit("d2", "2026-02-01", 20000, { category: "other" })], others);
    expect(viaIban!.from).toBeUndefined();
    expect(other!.from).toBeUndefined();
  });
});
