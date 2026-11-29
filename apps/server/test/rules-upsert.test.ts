import { describe, expect, it } from "vitest";
import { seedCsv } from "./csv-seed.ts";
import { setupApp } from "./helpers.ts";

const HEADER = "Kirjauspäivä;Määrä;Maksaja;Maksunsaaja;Nimi;Otsikko;Viitenumero;Valuutta";
const content = [HEADER, "2026/09/05;-44,15;FI12 1234 5600 0785 41;;;ESIMERKKI BENSA;;EUR"].join("\n");

type Rule = { id: number; field: string; pattern: string; category: string };
const post = (c: { call: (m: string, p: string, b?: unknown) => Promise<{ status: number; body: any }> }, pattern: string, category: string, field = "merchant_exact") =>
  c.call("POST", "/api/rules", { field, pattern, category });

describe("POST /api/rules is an upsert on field and pattern", () => {
  it("three identical posts store one rule", async () => {
    const { admin } = await setupApp();
    for (let i = 0; i < 3; i++) expect((await post(admin, "Esimerkki Bensa", "groceries")).status).toBe(200);
    expect((await admin.call("GET", "/api/rules")).body.rules).toHaveLength(1);
  });

  it("another category replaces the older answer, spacing and case compared as matching does", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    await post(admin, "Esimerkki Bensa", "groceries");
    const rows = async () => (await admin.call("GET", "/api/transactions")).body.items.map((t: { category: string }) => t.category);
    expect(await rows()).toEqual(["groceries"]);
    expect((await post(admin, " esimerkki  bensa ", "restaurants")).body.changed).toBe(1);
    const rules: Rule[] = (await admin.call("GET", "/api/rules")).body.rules;
    expect(rules).toHaveLength(1);
    expect(rules[0]!.category).toBe("restaurants");
    expect(await rows()).toEqual(["restaurants"]);
  });

  it("refuses a bad rule in the member's language, with the code beside the sentence", async () => {
    const { admin } = await setupApp();
    const refusals = async () => [
      (await post(admin, "Esimerkki Bensa", "groceries", "nothing")).body,
      (await post(admin, "Esimerkki Bensa", "no_such_category")).body,
      (await post(admin, "/bensa/", "groceries", "merchant")).body,
      (await post(admin, "|", "groceries", "merchant")).body,
      (await admin.call("PUT", "/api/merchants/category", { merchant: "Esimerkki Bensa", category: "no_such_category" })).body,
      (await admin.call("PATCH", "/api/transactions/none", { category: "no_such_category" })).body,
    ];
    const codes = ["rule.invalid", "rule.invalid", "rule.no_slashes", "rule.need_word", "rule.unknown_category", "rule.unknown_category"];
    const fi = await refusals();
    expect(fi.map((b) => b.messageCode)).toEqual(codes);
    expect(fi.map((b) => b.error)).toEqual([
      "Virheellinen sääntö.",
      "Virheellinen sääntö.",
      "Kirjoita pelkkä sana tai kauppiaan nimi ilman vinoviivoja.",
      "Kirjoita sana tai kauppiaan nimi.",
      "Tuntematon kategoria.",
      "Tuntematon kategoria.",
    ]);
    await admin.call("PUT", "/api/language", { language: "en" });
    const en = await refusals();
    expect(en.map((b) => b.messageCode)).toEqual(codes);
    expect(en.map((b) => b.error)).toEqual([
      "Invalid rule.",
      "Invalid rule.",
      "Write just a word or a merchant's name, without slashes.",
      "Write a word or a merchant's name.",
      "Unknown category.",
      "Unknown category.",
    ]);
    expect((await admin.call("GET", "/api/rules")).body.rules).toHaveLength(0);
  });

  it("previews the rows a rule would take with the compiled rule, only the user's own, and saves nothing", async () => {
    const { admin, member, s } = await setupApp();
    const ville = await member("ville");
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const preview = (c: typeof admin, pattern: string, field = "merchant") => c.call("GET", `/api/rules/preview?${new URLSearchParams({ field, pattern, category: "groceries" })}`);
    expect((await preview(admin, "bensa")).body).toEqual({ count: 1, examples: ["Esimerkki Bensa"] });
    expect((await preview(admin, "bensa", "merchant_exact")).body.count).toBe(0);
    expect((await preview(ville, "bensa")).body).toEqual({ count: 0, examples: [] });
    expect((await preview(admin, "/bensa/")).body.messageCode).toBe("rule.no_slashes");
    expect((await admin.call("GET", "/api/rules")).body.rules).toHaveLength(0);
  });

  it("another user's rule with the same pattern is theirs alone", async () => {
    const { admin, member } = await setupApp();
    const ville = await member("ville");
    await post(admin, "Esimerkki Bensa", "groceries");
    await post(ville, "Esimerkki Bensa", "restaurants");
    await post(ville, "Esimerkki Bensa", "restaurants");
    expect((await admin.call("GET", "/api/rules")).body.rules.map((r: Rule) => r.category)).toEqual(["groceries"]);
    expect((await ville.call("GET", "/api/rules")).body.rules.map((r: Rule) => r.category)).toEqual(["restaurants"]);
  });
});
