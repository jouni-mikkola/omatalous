import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildQuestions } from "../src/analysis/questions.ts";
import { normalizeMerchant } from "../src/merchant.ts";
import { knownBrand, moneyInKnowledge, webPurchaseGuess } from "../src/merchant-knowledge.ts";
import { enrichTransactions } from "../src/pipeline.ts";
import { type Account, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const row = (counterparty: string, description: string | null = null, counterpartyIban: string | null = null) => ({ merchant: normalizeMerchant(counterparty, description), counterparty, description, counterpartyIban });
const paid = (id: string, euros: number, counterparty: string, description: string | null = null): Transaction =>
  tx({ id, bookingDate: "2026-09-10", amountCents: -Math.round(euros * 100), ...row(counterparty, description) });
const run = (rows: Transaction[]) => {
  const changed = new Map(enrichTransactions(rows, [checking], [], new Map()).map((t) => [t.id, t]));
  return rows.map((t) => ({ ...t, ...changed.get(t.id) }));
};

describe("a brand of the table", () => {
  it("is known by a whole word of the payee or by the cleaned merchant name, and by nothing shorter", () => {
    expect(knownBrand(row("Osto USA BELLEVUE STEAMGAMES.COM"))).toBe("entertainment");
    expect(knownBrand(row("Osto PRT LISBOA PADDLE.NET* FASTMAIL"))).toBe("subscriptions");
    expect(knownBrand(row("ToriEsimerkki tavara", "260517001976 HELSINKI"))).toBe("shopping");
    // a shop that only begins with the word keeps its own name
    expect(knownBrand(row("TORI KEBAB OY"))).toBeNull();
    expect(knownBrand(row("NOTIONAL OY"))).toBeNull();
  });
});

describe("a row that looks like a web purchase", () => {
  it("is one behind a web shop's payment service, and not when the service or a money holder is all it names", () => {
    expect(webPurchaseGuess(row("Paytrail Oyj Esimerkkikauppa Oy", "9413906103", "FI2112345600000785"))).toBe("shopping");
    expect(webPurchaseGuess(row("PAYPAL"))).toBeNull();
    expect(webPurchaseGuess(row("PTL*Epassi", "260404000002 Helsinki"))).toBeNull();
    // a terminal's service sells anything
    expect(webPurchaseGuess(row("Osto FIN Jyvaskyla SumUp *Esimerkki Oy"))).toBeNull();
  });

  it("is a card account's row from another country, and at home only with the shop platform's mark or a domain", () => {
    expect(webPurchaseGuess(row("Osto USA CINCINNATI SP ESIMERKKI"))).toBe("shopping");
    expect(webPurchaseGuess(row("Osto FIN Helsinki SP ESIMERKKI"))).toBe("shopping");
    expect(webPurchaseGuess(row("Osto FIN Ylivieska Esimerkki.com"))).toBe("shopping");
    expect(webPurchaseGuess(row("Osto FIN Helsinki Esimerkki Oy"))).toBeNull();
    // the mark is a word in front of a name: not the last word, and not on an invoice
    expect(webPurchaseGuess(row("Osto FIN TAMPERE KONE SP"))).toBeNull();
    expect(webPurchaseGuess(row("SP KAUPPA OY", "12345", "FI2112345600000785"))).toBeNull();
    expect(webPurchaseGuess(row("Matti Meikalainen", "esimerkki.com tilaus", "FI2112345600000785"))).toBeNull();
  });
});

describe("money in that nothing recognised", () => {
  it("is money paid back from a public agency, and cash put in when a street address is all the row says", () => {
    expect(moneyInKnowledge(row("Liikenne- ja viestintävirasto", "Pano"))).toBe("reimbursements");
    expect(moneyInKnowledge(row("TRAFICOM"))).toBe("reimbursements");
    expect(moneyInKnowledge(row("", "40100 ESIMERKKIKATU 5 KAUPUNKI"))).toBe("cash");
    expect(moneyInKnowledge(row("", "00100 ISO ESIMERKKITIE 12 B KAUPUNKI"))).toBe("cash");
    // a company, a text with a payer and a text that is no address say nothing
    expect(moneyInKnowledge(row("Virastotalo Esimerkki Oy"))).toBeNull();
    expect(moneyInKnowledge(row("ESIMERKKI OY", "40100 ESIMERKKIKATU 5 KAUPUNKI"))).toBeNull();
    expect(moneyInKnowledge(row("", "40100 12345"))).toBeNull();
    expect(moneyInKnowledge(row("", "VIITE 40100 ESIMERKKIKATU 5 KAUPUNKI"))).toBeNull();
  });

  it("in the run the agency's money is Hyvitykset and the deposit cash, both as a guess, and neither is asked about", () => {
    const rows = run([
      tx({ id: "agency", bookingDate: "2026-09-10", amountCents: 60_000, ...row("Liikenne- ja viestintävirasto", "Pano") }),
      tx({ id: "cash", bookingDate: "2026-09-11", amountCents: 70_000, ...row("", "40100 ESIMERKKIKATU 5 KAUPUNKI") }),
      tx({ id: "plain", bookingDate: "2026-09-12", amountCents: 80_000, ...row("ESIMERKKI TMI") }),
    ]);
    expect(Object.fromEntries(rows.map((t) => [t.id, [t.category, t.categorySource]]))).toEqual({ agency: ["reimbursements", "guess"], cash: ["cash", "guess"], plain: ["income", "default"] });
    const asked = buildQuestions(createContext(rows, [checking], "2026-10-09"), { from: "2026-09-01", to: "2026-10-09" }, NO_INPUTS).items;
    expect(asked.map((i) => (i.kind === "payee_in" ? i.merchant : i.kind))).toEqual([rows.find((t) => t.id === "plain")!.merchant]);
  });
});

describe("in the run", () => {
  it("a brand is a rule's row, a web purchase a guess that is never asked about, and a refund follows the guess", () => {
    const salary = tx({ id: "s", bookingDate: "2026-09-01", amountCents: 300_000, merchant: "Esimerkki Oy", counterparty: "ESIMERKKI OY", description: "PALKKA" });
    const rows = run([
      salary,
      paid("brand", 20, "Osto USA BELLEVUE STEAMGAMES.COM"),
      ...["a", "b", "c"].map((id) => paid(id, 400, "Osto USA CINCINNATI SP ESIMERKKI")),
      tx({ id: "back", bookingDate: "2026-09-20", amountCents: 40_000, ...row("Hyvitys USA CINCINNATI SP ESIMERKKI") }),
      paid("plain", 400, "Osto FIN Helsinki Esimerkki Oy"),
    ]);
    const by = Object.fromEntries(rows.map((t) => [t.id, [t.category, t.categorySource]]));
    expect(by).toMatchObject({ brand: ["entertainment", "rule"], a: ["shopping", "guess"], b: ["shopping", "guess"], plain: ["other", "default"] });
    expect(rows.find((t) => t.id === "back")).toMatchObject({ category: "shopping", categorySource: "match" });
    const asked = buildQuestions(createContext(rows, [checking], "2026-10-09"), { from: "2026-09-01", to: "2026-10-09" }, NO_INPUTS).items;
    expect(asked.map((i) => (i.kind === "payee_out" ? i.merchant : i.kind))).toEqual([rows.find((t) => t.id === "plain")!.merchant]);
  });
});
