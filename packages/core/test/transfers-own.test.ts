// Money between the household's own connected accounts: the savings account, a joint account the bank typed as a loan,
// a payee named by an IBAN the mapper read from a Finnish account number, and a pair held up by Easter.
import { describe, expect, it } from "vitest";
import { householdAllocations, transferAllocations, transfersBetweenMembers } from "../src/pairing.ts";
import { detectTransfers } from "../src/transfers.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "chk", name: "Käyttötili", iban: "FI2112345600000785", currency: "EUR", type: "checking" };
const savings: Account = { id: "sav", name: "Säästötili", iban: "FI1410093000123458", currency: "EUR", type: "savings" };
// a joint current account the bank listed as a loan
const joint: Account = { id: "joint", name: "Yhteistili", iban: "FI5542345670000081", currency: "EUR", type: "loan" };
const mortgage: Account = { id: "home", name: "Asuntolaina", iban: "FI7979927990000006", currency: "EUR", type: "loan" };

const out = (accountId: string, bookingDate: string, cents: number, extra: Partial<Transaction> = {}) =>
  tx({ accountId, bookingDate, amountCents: -cents, category: "savings", categorySource: "rule", ...extra });
const into = (accountId: string, bookingDate: string, cents: number, extra: Partial<Transaction> = {}) =>
  tx({ accountId, bookingDate, amountCents: cents, category: "income", categorySource: "default", ...extra });
const shop = (accountId: string, bookingDate: string) => tx({ accountId, bookingDate, amountCents: -4590, category: "groceries", categorySource: "mcc" });

describe("transfers between own connected accounts", () => {
  it("money to the own savings account and its row there are one transfer, also without the payee's IBAN", () => {
    const rows = [out("chk", "2026-03-02", 20000), into("sav", "2026-03-03", 20000)];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(2);
  });

  it("money to a joint account that pays shops is a transfer, even when the bank typed it as a loan", () => {
    const rows = [
      out("chk", "2026-03-02", 50000, { counterpartyIban: joint.iban }),
      into("joint", "2026-03-02", 50000),
      shop("joint", "2026-03-04"),
      shop("joint", "2026-03-05"),
      shop("joint", "2026-03-06"),
    ];
    const found = detectTransfers(rows, [checking, joint]);
    expect([...found].sort()).toEqual([rows[0]!.id, rows[1]!.id].sort());
  });

  it("an instalment to the mortgage account stays debt service: a loan account that pays no shop is still a loan", () => {
    const rows = [
      out("chk", "2026-03-02", 90000, { counterpartyIban: mortgage.iban, category: "mortgage" }),
      into("home", "2026-03-02", 90000),
      shop("home", "2026-03-04"),
      shop("home", "2026-03-05"),
    ];
    expect(detectTransfers(rows, [checking, mortgage]).size).toBe(0);
  });

  it("the same sum on the same day to someone else's account stays spending", () => {
    const rows = [out("chk", "2026-03-02", 20000, { counterpartyIban: "FI4950009420028730", category: "p2p" }), into("sav", "2026-03-02", 20000)];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(0);
  });

  it("a payee's IBAN read from the bank's account number names the own account with no row to pair", () => {
    const rows = [out("sav", "2026-03-02", 61700, { counterpartyIban: "FI2112345600000785" })];
    expect(detectTransfers(rows, [checking, savings]).has(rows[0]!.id)).toBe(true);
  });

  it("a pair over Easter pairs: Good Friday and Easter Monday do not count toward the five days", () => {
    const rows = [out("chk", "2026-04-01", 11000), into("sav", "2026-04-07", 11000)];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(2);
  });

  it("six days with only a weekend between stay apart", () => {
    const rows = [out("chk", "2026-03-04", 11000), into("sav", "2026-03-10", 11000)];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(0);
  });

  it("a row the user put in a category is never a leg", () => {
    const rows = [out("chk", "2026-03-02", 20000, { categorySource: "user" }), into("sav", "2026-03-02", 20000)];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(0);
  });
});

describe("a leg that is proved takes its partner, and a purchase is no leg", () => {
  // the real transfer comes after the other rows in the input, and money in carries no IBAN, as a bank sends it
  const proved = () => [out("chk", "2026-03-03", 30000, { counterpartyIban: savings.iban }), into("sav", "2026-03-03", 30000)];
  const found = (rows: Transaction[]) => detectTransfers(rows, [checking, savings]);

  it("a payment with a terminal's text and the same sum, a day before, does not take the money into the savings account", () => {
    const purchase = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, description: "SUMUP *KUKKAKAUPPA ILO" });
    const rows = [purchase, ...proved()];
    expect([...found(rows)].sort()).toEqual([rows[1]!.id, rows[2]!.id].sort());
  });

  it("a payment with a merchant code and the same sum is no leg", () => {
    const purchase = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, mcc: "5411" });
    expect(found([purchase, ...proved()]).has(purchase.id)).toBe(false);
  });

  it("a card payment code rules no payment out: a bank books a card's settlement with one, and the card's money in pairs with it", () => {
    const card: Account = { id: "card", name: "Kortti", iban: "FI4950009420028730", currency: "EUR", type: "credit_card" };
    const settlement = tx({ id: "settlement", accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, bankTxnCode: "PMNT-CCRD-POSC" });
    const received = into("card", "2026-03-03", 30000, { id: "received" });
    expect([...detectTransfers([settlement, received], [checking, card])].sort()).toEqual(["received", "settlement"]);
  });

  it("a purchase with a merchant code or a terminal's text takes no money in from a person, with nothing else to pair with", () => {
    const gift = into("sav", "2026-03-03", 30000, { category: "p2p_in", categorySource: "rule" });
    const bought = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, mcc: "5411" });
    const sumup = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, description: "SUMUP *KUKKAKAUPPA ILO" });
    expect(found([bought, gift]).size).toBe(0);
    expect(found([sumup, gift]).size).toBe(0);
  });

  it("a card purchase no rule placed takes no money in from a person, whatever text the bank gave it", () => {
    const card: Account = { id: "card", name: "Kortti", iban: "FI4950009420028730", currency: "EUR", type: "credit_card" };
    const bought = tx({ id: "bought", accountId: "card", bookingDate: "2026-03-02", amountCents: -28000, counterparty: "Osto FIN Helsinki SumUp *Kukkakauppa Oy" });
    const gift = into("chk", "2026-03-02", 28000, { id: "gift", category: "p2p_in", categorySource: "rule", description: "Siirto-maksu" });
    expect(detectTransfers([bought, gift], [checking, card], { issuerFallback: false }).size).toBe(0);
  });

  it("a payment to a person with the same sum, earlier in the input, does not take the money in of a proved transfer", () => {
    const person = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, category: "p2p", categorySource: "rule" });
    const rows = [person, ...proved()];
    const result = found(rows);
    expect(result.has(person.id)).toBe(false);
    expect(result.has(rows[1]!.id) && result.has(rows[2]!.id)).toBe(true);
  });

  it("each row is in at most one pair", () => {
    const rows = [
      tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, category: "p2p", categorySource: "rule" }),
      ...proved(),
      into("sav", "2026-03-04", 30000),
    ];
    const { allocations } = transferAllocations(rows, [checking, savings]);
    for (const [id, parts] of allocations) {
      expect(parts.length).toBe(1);
      expect(allocations.get(parts[0]!.partnerId)![0]!.partnerId).toBe(id);
    }
  });

  it("in the household view a payment to the joint account takes the money in the other member's rows left open, with no payer account", () => {
    const other: Account = { id: "chk2", name: "Toisen tili", iban: "FI4950009420028730", currency: "EUR", type: "checking" };
    const shared: Account = { ...joint, type: "checking" };
    const ownerOf = (accountId: string) => (accountId === "chk2" ? "b" : "a");
    const sent = tx({ id: "sent", accountId: "chk2", bookingDate: "2026-03-03", amountCents: -45000, counterpartyIban: shared.iban, category: "transfer", categorySource: "transfer" });
    const received = tx({ id: "received", accountId: "joint", bookingDate: "2026-03-03", amountCents: 45000, counterpartyIban: null, category: "p2p_in", categorySource: "rule" });
    const { allocations, between } = householdAllocations([sent, received], [checking, shared, other], ownerOf);
    expect(allocations.get("sent")?.[0]?.partnerId).toBe("received");
    expect(between.has("received")).toBe(true);
    expect(transfersBetweenMembers([sent, received], [checking, shared, other], ownerOf)).toEqual(new Set(["sent", "received"]));
  });

  it("a stored leg that names no account of another member takes none of the money in left open", () => {
    const other: Account = { id: "chk2", name: "Toisen tili", iban: "FI4950009420028730", currency: "EUR", type: "checking" };
    const ownerOf = (accountId: string) => (accountId === "chk2" ? "b" : "a");
    const drawn = tx({ id: "drawn", accountId: "chk2", bookingDate: "2026-03-03", amountCents: -45000, counterpartyIban: null, category: "transfer", categorySource: "transfer" });
    const received = tx({ id: "received", accountId: "chk", bookingDate: "2026-03-03", amountCents: 45000, counterpartyIban: null, category: "p2p_in", categorySource: "rule" });
    const { allocations, between } = householdAllocations([drawn, received], [checking, other], ownerOf);
    expect(allocations.has("drawn")).toBe(false);
    expect(between.has("received")).toBe(false);
  });

  it("a payment a rule made a transfer stays a leg, whatever text it has", () => {
    const topUp = tx({ accountId: "chk", bookingDate: "2026-03-02", amountCents: -30000, description: "SUMUP *OMA", category: "transfer", categorySource: "rule" });
    expect(found([topUp, into("sav", "2026-03-03", 30000)]).size).toBe(2);
  });
});

describe("money between people is no transfer between own accounts without proof", () => {
  const person = (accountId: string, bookingDate: string, cents: number, extra: Partial<Transaction> = {}) =>
    tx({ accountId, bookingDate, amountCents: cents, category: cents < 0 ? "p2p" : "p2p_in", categorySource: "rule", ...extra });
  const teuvo: Account = { ...checking, holder: "KORHONEN TEUVO" };
  const aino: Account = { id: "chk2", name: "Toisen tili", iban: "FI4950009420028730", currency: "EUR", type: "checking", holder: "LEHTONEN AINO" };
  const ownerOf = (accountId: string) => (accountId === "chk2" ? "b" : "a");

  it("a payment to a person and money in from a person of the same sum stay person money", () => {
    const rows = [person("chk", "2026-03-02", -20000), person("sav", "2026-03-03", 20000, { counterparty: "Kaisa Virtanen" })];
    expect(detectTransfers(rows, [checking, savings]).size).toBe(0);
  });

  it("they pair when the money in names a holder of the account the payment left", () => {
    const rows = [person("chk", "2026-03-02", -20000), person("sav", "2026-03-03", 20000, { counterparty: "Teuvo Korhonen" })];
    expect(detectTransfers(rows, [teuvo, savings]).size).toBe(2);
  });

  it("in the household view money in that names a member pairs with that member's payment of the same sum", () => {
    const sent = person("chk2", "2026-03-03", -45000, { id: "sent" });
    const received = person("chk", "2026-03-03", 45000, { id: "received", counterparty: "Aino Lehtonen" });
    const { allocations, between } = householdAllocations([sent, received], [teuvo, aino], ownerOf);
    expect(allocations.get("sent")?.[0]?.partnerId).toBe("received");
    expect(between.has("received")).toBe(true);
  });

  it("a stranger with a member's name and no payment of that sum from the member's account stays unpaired", () => {
    const received = person("chk", "2026-03-03", 45000, { id: "received", counterparty: "Aino Lehtonen" });
    const elsewhere = person("chk2", "2026-03-03", -45100, { id: "elsewhere" });
    const { allocations, between } = householdAllocations([received, elsewhere], [teuvo, aino], ownerOf);
    expect(allocations.size).toBe(0);
    expect(between.has("received")).toBe(false);
    expect(transfersBetweenMembers([received, elsewhere], [teuvo, aino], ownerOf).size).toBe(0);
  });
});
