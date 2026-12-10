/** Categorisation of merchants, as in categorize.test.ts: people against merchants, foreign brands, the user's own rule behind a category and payee words. */
import { describe, expect, it } from "vitest";
import { categorize, compileRules } from "../src/categorize.ts";
import { builtinWordOf, ownRuleOf } from "../src/categorize-own-rule.ts";

const rules = compileRules([]);
const tx = (merchant: string, amountCents: number, extra: { description?: string; mcc?: string } = {}) => ({
  merchant,
  counterparty: null,
  description: extra.description ?? merchant,
  mcc: extra.mcc ?? null,
  amountCents,
});

describe("people vs merchants", () => {
  const cat = (counterparty: string, description: string, cents: number) =>
    categorize({ merchant: counterparty, counterparty, description, mcc: null, amountCents: cents }, compileRules([])).category;

  it.each(["ELISA VIRTANEN", "OTTO MÄKINEN", "SILJA KORHONEN", "MATTI VIRTA", "HELEN LAINE", "ASKO NIEMINEN", "JUHA ESKELINEN", "ANNA-LIISA SALO"])(
    "MobilePay with %s is a payment between people",
    (name) => {
      expect(cat(name, "MOBILEPAY", -2000)).toBe("p2p");
      expect(cat(name, "MOBILEPAY", 2000)).toBe("p2p_in");
    },
  );

  // the shape of a name is the one the register lookup reads (wording isPersonShaped): an initial, a comma, an apostrophe
  it.each(["HELEN J. LAINE", "LAINE, HELEN", "H. LAINE", "ELISA O'ESIMERKKI", "ELISA2 VIRTANEN"])("MobilePay with %s is a payment between people", (name) => {
    expect(cat(name, "MOBILEPAY", -2000)).toBe("p2p");
    expect(cat(name, "MOBILEPAY", 2000)).toBe("p2p_in");
  });

  it("SA, SE and AS are words of a name, as they are to the register", () => {
    expect(cat("ELISA DE SA", "MOBILEPAY", -2000)).toBe("p2p");
    expect(cat("HELEN SE JIN", "MOBILEPAY", -2000)).toBe("p2p");
    // the cost: a company named by one brand word and such a form reads as a person too
    expect(cat("ZALANDO SE", "MOBILEPAY", -2000)).toBe("p2p");
    expect(cat("ZALANDO SE", "KORTTIOSTO", -2000)).toBe("shopping");
  });

  it("a brand with a chain's letter and hyphen or with a digit is no first name", () => {
    expect(cat("S-MARKET ESIMERKKI", "MOBILEPAY", -1500)).toBe("groceries");
    expect(cat("K-RAUTA ESIMERKKI", "MOBILEPAY", -1500)).toBe("home");
    expect(cat("R-KIOSKI ESIMERKKI", "MOBILEPAY", -1500)).toBe("groceries");
    expect(cat("FITNESS24 SEVEN", "MOBILEPAY", -1000)).toBe("fitness");
    expect(cat("ANNA-LIISA HELEN", "MOBILEPAY", -1500)).toBe("p2p");
  });

  it("a company form at either end is a company's to the rules, also one a first name begins with", () => {
    expect(cat("AB ESIMERKKI", "MOBILEPAY", -1000)).toBe("other");
    expect(cat("KY HELEN", "MOBILEPAY", -1000)).toBe("utilities");
    expect(cat("HELEN LAINE OY", "MOBILEPAY", -1000)).toBe("utilities");
  });

  // since 2022 the app is Vipps MobilePay, and the bank text says Vipps (or both words) on rows of the new brand
  it.each(["VIPPS", "VIPPS MOBILEPAY", "Vipps MobilePay Oy"])("a %s payment to or from a person is a payment between people", (description) => {
    expect(cat("ELISA VIRTANEN", description, -2000)).toBe("p2p");
    expect(cat("ELISA VIRTANEN", description, 2000)).toBe("p2p_in");
    expect(cat("ANNA-LIISA SALO", description, -1500)).toBe("p2p");
  });

  it("a Vipps payment to a payee with a company form is not a payment to a person", () => {
    expect(cat("ELISA OYJ", "VIPPS", -2990)).toBe("telecom");
    expect(cat("K-MARKET KAMPPI", "VIPPS MOBILEPAY", -1500)).toBe("groceries");
    expect(cat("TIKKURILAN TIIKERIT RY", "VIPPS", -1000)).toBe("other");
    expect(cat("KAHVIPAAHTIMO OY", "VIPPS", 1000)).toBe("income");
  });

  it("Vipps is a word of its own: a merchant that only contains it is not a payment between people", () => {
    expect(cat("VIPPSTAD KIOSKI", "KORTTIOSTO", -1000)).not.toBe("p2p");
    expect(cat("ELISA VIRTANEN", "KORTTIOSTO", -1000)).not.toBe("p2p");
  });

  it("still recognises companies paid with MobilePay", () => {
    expect(cat("ELISA OYJ", "MOBILEPAY", -2990)).toBe("telecom");
    expect(cat("K-MARKET KAMPPI", "MOBILEPAY", -1500)).toBe("groceries");
    expect(cat("KESÄKAHVILA MAJAKKA", "MOBILEPAY", -1260)).toBe("restaurants");
    expect(cat("LÄHIAPTEEKKI KUNTTU", "MOBILEPAY", -1260)).toBe("health");
    expect(cat("ESPRESSO HOUSE ITIS", "MOBILEPAY", -590)).toBe("restaurants");
    expect(cat("TIKKURILAN TIIKERIT RY", "MOBILEPAY", -1000)).toBe("other");
    expect(cat("KAHVIPAAHTIMO OY", "MOBILEPAY", 1000)).toBe("income");
    expect(cat("ELISA VIRTANEN", "E-LASKU", -2990)).toBe("telecom"); // no MobilePay: the merchant word wins as before
  });

  it("an insurance payout is a reimbursement, a premium is insurance", () => {
    expect(cat("LÄHITAPIOLA", "VAKUUTUSKORVAUS VAHINKO 123", 200000)).toBe("reimbursements");
    expect(cat("POHJOLA VAKUUTUS OY", "KORVAUS", 50000)).toBe("reimbursements");
    expect(cat("IF VAHINKOVAKUUTUS OY", "VAKUUTUSMAKSU", -14230)).toBe("insurance");
  });
});

describe("foreign brands a household pays", () => {
  const cat = (merchant: string, description: string | null, cents: number, counterparty: string | null = merchant) =>
    categorize({ merchant, counterparty, description, mcc: null, amountCents: cents }, compileRules([])).category;

  it("a car maker is a car at a service's sum and a purchase from 1 500 euros, either way of the money", () => {
    for (const brand of ["SKODA", "PEUGEOT", "RENAULT", "MERCEDES-BENZ", "AUDI", "HONDA", "CITROEN", "CITROËN"]) {
      expect(cat(brand, null, -149_999)).toBe("car");
      expect(cat(brand, null, -150_000)).toBe("vehicle_purchase");
      expect(cat(brand, null, 150_000)).toBe("vehicle_purchase");
    }
    // service and parts are upkeep at any sum
    expect(cat("SKODA SERVICE", null, -250_000)).toBe("car");
    expect(cat("AUDI VARAOSAT", null, -250_000)).toBe("car");
  });

  it("a maker's lorries, finance arm and a bare given name are no car", () => {
    expect(cat("RENAULT TRUCKS", null, -9000)).not.toBe("car");
    expect(cat("MERCEDES-BENZ FINANCIAL SERVICES", null, -9000)).not.toBe("car");
    expect(cat("MERCEDES", null, -9000)).toBe("other");
    expect(cat("KIA", null, -9000)).toBe("other");
    expect(cat("KIA FINLAND", null, -9000)).toBe("other");
  });

  it("a car brand stands whole: a street, a place or a longer word is not it", () => {
    expect(cat("AUDIBLE", null, -999)).toBe("subscriptions");
    expect(cat("HONDALA OY", null, -9000)).toBe("other");
    expect(cat("SKODAN KATU 5", null, -9000)).toBe("other");
    expect(cat("AUDITOINTI OY", null, -9000)).toBe("other");
  });

  it("a refund and a payment in from the car maker's financier is no loan payment", () => {
    expect(cat("TOYOTA FINANCIAL SERVICES", "HYVITYS", 6000)).toBe("reimbursements");
    expect(cat("TOYOTA FINANCIAL SERVICES", "RAHOITUS 44512", 1_200_000)).toBe("income");
    expect(cat("TOYOTA FINANCIAL SERVICES", "ERA 10/2026", -32_000)).toBe("loans");
    // the Finnish finance company's payout is still a loan drawn
    expect(cat("TOYOTA FINANCE FINLAND OY", "RAHOITUS 44512", 1_200_000)).toBe("credit_draw");
  });

  it("the narrowed patterns need the whole phrase", () => {
    for (const merchant of ["WISE", "WISE GUYS OY", "NELLY", "ABOUT YOU", "ZOOM", "PROTON", "AEGEAN", "TRIP", "DISCORD", "RITUALS", "LOT", "COME ON", "OVHAUS", "ESETTI", "XOVH"]) {
      expect(cat(merchant, null, -2000)).toBe("other");
    }
  });

  it("a MobilePay or transfer row to a person named like a brand is a person's", () => {
    for (const name of ["NELLY MEIKALAINEN", "PROTON MEIKALAINEN", "WISE MEIKALAINEN", "MERCEDES MEIKALAINEN", "KIA MEIKALAINEN", "COME ON MEIKALAINEN", "AUDI MEIKALAINEN", "HONDA MEIKALAINEN"]) {
      expect(cat(name, "MOBILEPAY", -2000)).toBe("p2p");
      expect(cat(name, "SIIRTO HENKILOLLE", -2000)).toBe("p2p");
      expect(cat(name, "MOBILEPAY", 2000)).toBe("p2p_in");
    }
    expect(cat("NELLY MEIKALAINEN", "SIIRTO", -2000)).toBe("other");
  });

  it("the specific brand wins over the broader one that holds its word", () => {
    expect(cat("BOLT FOOD", null, -2500)).toBe("food_delivery");
    expect(cat("BOLT.EU/R/HELSINKI", null, -1500)).toBe("transport");
    expect(cat("AWS EMEA", null, -500)).toBe("subscriptions");
    expect(cat("AMAZON EU SARL", null, -2500)).toBe("shopping");
    expect(cat("GOOGLE CLOUD EMEA", null, -500)).toBe("subscriptions");
    expect(cat("GOOGLE *YOUTUBE", null, -1299)).toBe("subscriptions");
    expect(cat("MICROSOFT *XBOX", null, -1999)).toBe("subscriptions");
  });

  it("a brand word beside a Finnish street or place is the brand only when it stands whole", () => {
    expect(cat("OVH HELSINKI", null, -700)).toBe("subscriptions");
    expect(cat("ESET HELSINKI", null, -3000)).toBe("subscriptions");
    expect(cat("OVHINTIE 5", null, -700)).toBe("other");
    expect(cat("ESETINTIE 5 TAMPERE", null, -3000)).toBe("other");
    expect(cat("KFC TAMPERE", null, -1290)).toBe("restaurants");
    expect(cat("KFCKATU TAMPERE", null, -1290)).toBe("other");
  });

  it("money moved through a foreign account is a transfer, never spending, and Western Union is a person paid", () => {
    expect(cat("REVOLUT BANK UAB", "TOP-UP", -5000)).toBe("transfer");
    expect(cat("WISE EUROPE SA", null, 5000)).toBe("transfer");
    expect(cat("WESTERN UNION", null, -15000)).toBe("p2p");
  });
});

describe("the user's own rule behind a row's category", () => {
  const own = compileRules([
    { id: 1, field: "merchant", pattern: "Kahvila", category: "restaurants", priority: 10 },
    { id: 2, field: "description", pattern: "vuokra", category: "housing", priority: 10 },
  ]);

  it("is the first of the user's rules that takes the row, when it gives the category the row has", () => {
    expect(ownRuleOf(tx("KAHVILA ESIMERKKI", -450), "restaurants", own)?.id).toBe(1);
    expect(ownRuleOf(tx("ESIMERKKI OY", -90_000, { description: "Vuokra lokakuu" }), "housing", own)?.id).toBe(2);
  });

  it("names the word of the app's own rule that took the row, and none when the category came from elsewhere", () => {
    expect(builtinWordOf(tx("PRISMA ESIMERKKI", -4000), "groceries")).toMatch(/PRISMA/);
    expect(builtinWordOf(tx("PRISMA ESIMERKKI", -4000), "transfer")).toBeNull();
    expect(builtinWordOf(tx("Matti Meikäläinen", -500), "other")).toBeNull();
  });

  it("is none when no rule of the user's takes the row, or the row's category came from elsewhere", () => {
    // a rule of the app took it: no rule of the user's matches
    expect(ownRuleOf(tx("PRISMA ESIMERKKI", -4000), "groceries", own)).toBeNull();
    // the user's rule matches but the row has another category, so a later step gave it
    expect(ownRuleOf(tx("KAHVILA ESIMERKKI", -450), "transfer", own)).toBeNull();
  });

  describe("for money in", () => {
    const both = compileRules([
      { id: 3, field: "merchant", pattern: "Esimerkki Klinikka", category: "health", priority: 5 },
      { id: 4, field: "description", pattern: "palkkio", category: "sales", priority: 10 },
      { id: 5, field: "merchant", pattern: "Prisma", category: "home", priority: 10 },
    ]);
    const klinikka = (cents: number) => tx("ESIMERKKI KLINIKKA", cents, { description: "palkkio lokakuu" });

    it("names the rule of income when the payee also has a rule of spending that the pipeline passes by", () => {
      expect(ownRuleOf(klinikka(5000), "sales", both)?.id).toBe(4);
      expect(ownRuleOf(klinikka(-5000), "health", both)?.id).toBe(3);
    });

    it("names a rule of spending when a shop's refund stays in its category", () => {
      expect(ownRuleOf(tx("PRISMA", 4000), "home", both)?.id).toBe(5);
    });

    it("names the rule of income, not an earlier rule of spending that the built-in rules would also keep for the row", () => {
      const bonus = compileRules([
        { id: 6, field: "merchant", pattern: "Prisma", category: "home", priority: 5 },
        { id: 7, field: "description", pattern: "kampanjapalkkio", category: "sales", priority: 10 },
      ]);
      const row = tx("PRISMA", 4000, { description: "kampanjapalkkio" });
      expect(ownRuleOf(row, "sales", bonus)?.id).toBe(7);
    });

    it("names none when the rule of spending was passed by and nothing else of the user's takes the row", () => {
      expect(ownRuleOf(tx("ESIMERKKI KLINIKKA", 5000, { description: "viesti" }), "health", both)).toBeNull();
    });
  });
});

describe("payee words of an authority, an association and a burger bar", () => {
  const out = (merchant: string, euros: number) => categorize(tx(merchant, Math.round(euros * 100)), rules).category;

  it("an authority paid by credit transfer is an office's fee, never a person", () => {
    const input = { merchant: "Rannikko- ja saaristovirasto", counterparty: "Rannikko- ja saaristovirasto", description: null, mcc: null, reference: null, counterpartyIban: "FI2112345600000785", amountCents: -15768 };
    expect(categorize(input, rules).category).toBe("public_fees");
  });

  it.each([
    ["Kalastajaliitto", "memberships"],
    ["Kalastajaliitto ry", "memberships"],
    ["Mannerheimin Lastensuojeluliitto", "gifts_donations"],
    ["MCD Espoo", "restaurants"],
    ["McDonald's Espoo", "restaurants"],
  ])("%s → %s", (merchant, category) => {
    expect(out(merchant, -28)).toBe(category);
  });
});

describe("a card's merchant code against name words of money moving", () => {
  const cat = (merchant: string, mcc: string | undefined, cents = -2500) => categorize(tx(merchant, cents, { mcc }), rules).category;

  it.each([
    ["TITAN SPORTS BAR", "5813", "restaurants"],
    ["OTTO GMBH", "5311", "shopping"],
    ["OTTO GMBH", undefined, "cash"],
    ["TITAN SPORTS BAR", "5999", "investments"],
    ["NORDNET", "6211", "investments"],
    ["NORDNET", undefined, "investments"],
    ["AVANZA", undefined, "investments"],
    ["OSAKESAASTOTILI", undefined, "investments"],
    ["ATM KAMPPI", "6011", "cash"],
    ["ELAKEVAKUUTUS", "6300", "pension"],
    ["KATEISNOSTO TESTIKAUPPA", "5411", "cash"],
  ])("%s with code %s → %s", (merchant, mcc, category) => {
    expect(cat(merchant, mcc)).toBe(category);
  });
});
