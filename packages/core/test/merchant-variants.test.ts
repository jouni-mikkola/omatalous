/** One payee written differently by the bank is one merchant. Every name here is made up. */
import { describe, expect, it } from "vitest";
import { normalizeMerchant } from "../src/merchant.ts";
import { categorize, compileRules } from "../src/categorize.ts";
import { sameShop } from "../src/merchant-family.ts";
import { mergeMerchantVariants } from "../src/merchant-variants.ts";

const rowsOf = (...names: string[]) => names.map((merchant, i) => ({ id: `r${i}`, merchant }));
const merged = (...names: string[]) => {
  const out = mergeMerchantVariants(rowsOf(...names));
  return names.map((n, i) => out.get(`r${i}`) ?? n);
};

describe("mergeMerchantVariants", () => {
  it("joins a cut, a reordered and a fuller person's name", () => {
    expect(merged("Sonja Elisa Ma", "Sonja Elisa Maria", "Wesa Sonja Elisa Maria")).toEqual(Array(3).fill("Wesa Sonja Elisa Maria"));
    expect(merged("Ossi Tuomas Su", "Surma-Aho Ossi Tuomas", "Ossi Tuomas Surma-Aho")).toEqual(Array(3).fill("Ossi Tuomas Surma-Aho"));
    expect(merged("Simo-Santeri Oyst", "Öysti Simo-Santeri")).toEqual(Array(2).fill("Öysti Simo-Santeri"));
  });

  it("joins a name with the same name written in another month, which is in the history only", () => {
    const out = mergeMerchantVariants(rowsOf("Sonja Elisa Maria Wesa"), new Map([["Wesa Sonja Elisa Maria", 40]]));
    expect(out.get("r0")).toBe("Wesa Sonja Elisa Maria");
  });

  it("joins the spellings of one public body and its cut name", () => {
    const names = ["Jyvaskylan Kaupunki", "Jyväskylän Kaupunki", "Jyvaskylan Kaupun", "Liikenne- Ja Viestintävirasto", "Liikenne Ja Viestintavirasto"];
    expect(merged(...names)).toEqual(["Jyväskylän Kaupunki", "Jyväskylän Kaupunki", "Jyväskylän Kaupunki", "Liikenne- Ja Viestintävirasto", "Liikenne- Ja Viestintävirasto"]);
  });

  it("leaves apart names that only share a first word, and a cut name with two fuller names that disagree", () => {
    expect(merged("Kahvila Ilo", "Kahvila Ilmari")).toEqual(["Kahvila Ilo", "Kahvila Ilmari"]);
    expect(merged("Matti Meikäläinen", "Mobilepay Matti Meikäläinen")).toEqual(["Matti Meikäläinen", "Mobilepay Matti Meikäläinen"]);
    expect(merged("Anna Virtanen", "Anna Korhonen")).toEqual(["Anna Virtanen", "Anna Korhonen"]);
    expect(merged("Pekka Matti Ma", "Pekka Matti Maki", "Pekka Matti Mattila")).toEqual(["Pekka Matti Ma", "Pekka Matti Maki", "Pekka Matti Mattila"]);
  });

  it("leaves a single name and the placeholder alone", () => {
    expect(mergeMerchantVariants(rowsOf("Mikkola", "Jouni Mikkola", "Tuntematon")).size).toBe(0);
  });
});

describe("one shop written with a place, a company form or a store number (sameShop)", () => {
  it.each([
    ["Rusta Jyvaskyla", "Rusta Oy"],
    ["Rusta Espoo 12", "Rusta"],
    ["Gloria Jyvaskyl", "Gloria Jyvaskyla"],
    ["Caffitella Vaaj", "Caffitella Sepp"],
    ["Rusta Jyvaskyla Kel", "Rusta Espoo"],
    ["Mallitalo Ab", "Mallitalo Iso Omena"],
  ])("%s and %s are one shop", (a, b) => expect(sameShop(a, b)).toBe(true));

  it.each([
    ["Kahvila Ilo", "Kahvila Ilmari"],
    ["Kauppa Espoo", "Kauppa Turku"],
    ["Jyvaskylan Pet", "Jyvaskylan Meh"],
    ["Pizzeria Mamma Mia", "Pizzeria Mamma Roma"],
    ["Matti Virtanen", "Matti Virtanen Oy"],
    ["Amazon Luxembourg", "Amazon Espoo"],
    ["Mobilepay Rusta", "Mobilepay Rusta Oy"],
    ["Karkkainen Matti", "Karkkainen Oy"],
    ["Rusta Eats", "Rusta Oy"],
  ])("%s and %s are two", (a, b) => expect(sameShop(a, b)).toBe(false));

  it("a rule for one spelling reaches the others, but not a spelling with a rule of its own", () => {
    const row = (merchant: string) => ({ merchant, counterparty: null, description: merchant, mcc: null, amountCents: -2000 });
    const rules = compileRules([
      { field: "merchant_exact", pattern: "Rusta Espoo", category: "shopping", priority: 5 },
      { field: "merchant_exact", pattern: "Rusta Turku", category: "home", priority: 5 },
    ]);
    expect(categorize(row("Rusta Oy"), rules).category).toBe("shopping");
    expect(categorize(row("Rusta Turku"), rules).category).toBe("home");
    expect(categorize(row("Rusta Eats"), rules).category).not.toBe("shopping");
    // the bare name is its own: an upgrade that joins spellings leaves it with the rows it chose it for
    expect(categorize(row("Rusta"), rules).category).not.toBe("shopping");
  });
});

describe("brands a card account writes with the town glued on", () => {
  it.each([
    [null, "Osto FIN JYVASKYLA MCDJYVASKYLAPALOKKA", "McDonald's"],
    [null, "Osto FIN JYVASKYLA HESB KAUPPAKATU", "Hesburger"],
    [null, "Osto FIN Jyvaeskylae JulaJyvaeskylae Seppae", "Jula"],
    [null, "Osto FIN JYSKA TOKMANNI JYVASKYLA JYS", "Jysk"],
    ["ToriIltalaukku/Juhlal", "260930002782 HELSINKI", "Tori"],
    ["Tori ASUS RT-AC2900 wi", "251019001269 HELSINKI", "Tori"],
    ["Tori Kebab", "Kortti 1234", "Tori Kebab"],
    ["TYKY", "Kortti 1234", "Tyky"],
  ])("%s %s → %s", (counterparty, description, expected) => expect(normalizeMerchant(counterparty, description)).toBe(expected));
});
