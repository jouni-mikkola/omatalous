/** A row nothing recognised is filed by its evidence as a fallback guess, never left in Muut menot or Muut tulot. */
import { describe, expect, it } from "vitest";
import { enrichTransactions } from "../src/pipeline.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const IBAN = "FI2112345600000785";
const row = (id: string, bookingDate: string, amountCents: number, merchant: string, more: Partial<Transaction> = {}): Transaction =>
  tx({ id, bookingDate, amountCents, merchant, counterparty: merchant, ...more });
const run = (rows: Transaction[], guessOpen = true) => {
  const changed = new Map(enrichTransactions(rows, [checking], [], new Map(), undefined, undefined, undefined, undefined, guessOpen).map((t) => [t.id, t]));
  return Object.fromEntries(rows.map((t) => [t.id, [(changed.get(t.id) ?? t).category, (changed.get(t.id) ?? t).categorySource]]));
};

describe("the fallback guess", () => {
  it("files a card payment by its sum, a payment between accounts as a purchase and a monthly run as a subscription", () => {
    const monthly = ["03", "04", "05"].map((m) => row(`run${m}`, `2026-${m}-04`, -1_290, "Qwertyn Palvelu", { counterpartyIban: IBAN }));
    const by = run([
      row("small", "2026-06-02", -650, "Zorblax Pajaa", { description: "260601000012 Jyvaskyla" }),
      row("large", "2026-06-02", -4_200, "Zorblax Kauppa", { description: "260601000013 Jyvaskyla" }),
      row("invoice", "2026-06-03", -3_100, "Vrentex Palvelut", { counterpartyIban: IBAN, reference: "RF031214762430465852635" }),
      ...monthly,
    ]);
    expect(by).toMatchObject({ small: ["restaurants", "fallback"], large: ["shopping", "fallback"], invoice: ["shopping", "fallback"], run03: ["subscriptions", "fallback"], run05: ["subscriptions", "fallback"] });
  });

  it("reads a benefit wallet's sum and weekday, a person by a payment between accounts, and money in by its payer", () => {
    const by = run([
      row("lunch", "2026-06-03", -2_000, "Epassi"),
      row("weekend", "2026-06-06", -2_000, "Epassi"),
      row("person", "2026-06-10", -4_000, "Maija Esimerkki", { counterpartyIban: IBAN }),
      row("from-person", "2026-06-11", 5_500, "Pekka Esimerkki", { counterpartyIban: IBAN }),
      row("from-firm", "2026-06-12", 8_000, "Vrentex Palvelut", { counterpartyIban: IBAN }),
      row("interest", "2026-06-13", 3, "Esimerkki Pankki", { bankTxnCode: "MCOP-INTR" }),
    ]);
    expect(by).toMatchObject({ lunch: ["restaurants", "fallback"], weekend: ["fitness", "fallback"], person: ["p2p", "fallback"], "from-person": ["p2p_in", "fallback"], "from-firm": ["reimbursements", "fallback"], interest: ["investment_income", "fallback"] });
  });

  it("leaves a row the household set, and every row as it was when the step is not asked for", () => {
    const set = row("set", "2026-06-02", -650, "Zorblax Pajaa", { category: "health", categorySource: "user" });
    const open = row("open", "2026-06-02", -650, "Zorblax Pajaa");
    expect(run([set, open]).set).toEqual(["health", "user"]);
    expect(run([open], false).open).toEqual(["other", "default"]);
  });
});
