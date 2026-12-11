import { describe, expect, it } from "vitest";
import { seedCsv } from "./csv-seed.ts";
import { setupApp } from "./helpers.ts";

const HEADER = "Kirjauspäivä;Määrä;Maksaja;Maksunsaaja;Nimi;Otsikko;Viitenumero;Valuutta";
const CHECKING = "FI12 1234 5600 0785 41";
const SAVINGS = "FI45 1234 5600 0921 77";
const file = (...rows: string[]) => [HEADER, ...rows].join("\n");

const content = file(
  `2026/09/20;-12,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`,
  `2026/09/02;-30,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`,
  `2026/09/06;35,00;;${CHECKING};;XYZZY TUNTEMATON;;EUR`,
  `2026/09/10;-55,50;${CHECKING};;;QWERTY PUOTI;;EUR`,
  `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/12;-20,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/14;-8,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/15;-7,00;${CHECKING};;KÄRKKÄINEN TMI;LASKU;;EUR`,
);

type Item = { merchant: string; category: string; count: number; totalCents: number; inCents: number; monthlyCents: number | null; trendChangeCents: number | null; tint: number | null; lastDate: string; rule: { id: number; category: string } | null };
type Client = Awaited<ReturnType<typeof setupApp>>["admin"];

const names = (items: Item[]) => items.map((i) => i.merchant);
const list = async (c: Client, query = ""): Promise<Item[]> => (await c.call("GET", `/api/merchants${query}`)).body.items;
const months = async (c: Client, query = ""): Promise<number> => (await c.call("GET", `/api/merchants${query}`)).body.months;
const one = async (c: Client, merchant: string) => (await list(c)).find((i) => i.merchant === merchant);

async function withData() {
  const app = await setupApp();
  const r = await seedCsv(app.s, app.admin, { content, accountName: "Käyttötili" });
  expect(r.status).toBe(200);
  return app;
}

describe("GET /api/merchants", () => {
  it("lists businesses only: a person paid or paid by stays out, unless a rule moved the name to a business category", async () => {
    const { admin, s } = await setupApp();
    const payee = (iban: string, name: string) => `2026/09/03;-50,00;${CHECKING};${iban};${name};;;EUR`;
    const rows = [payee("FI49 5000 9420 0287 31", "LIISA VIRTANEN"), payee("FI21 1234 5600 0007 85", "MAIJA NIEMINEN"), `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`];
    await seedCsv(s, admin, { content: file(...rows), accountName: "Käyttötili" });
    const all = (await admin.call("GET", "/api/transactions?limit=50")).body.items as { merchant: string; category: string }[];
    expect(all.filter((t) => t.category === "p2p").map((t) => t.merchant).sort()).toEqual(["Liisa Virtanen", "Maija Nieminen"]);
    expect(names(await list(admin))).toEqual(["Lidl"]);

    // a rule that files the name as a business keeps it in the list
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Maija Nieminen", category: "shopping" })).status).toBe(200);
    expect(names(await list(admin)).sort()).toEqual(["Lidl", "Maija Nieminen"]);
  });

  it("leaves out a person of the household whatever the category of the rows, unless a rule moved the name", async () => {
    const { admin, s } = await setupApp();
    await s.agreements.replaceMembers([{ id: "m1", name: "Kaisa Esimerkki", isNew: true }], "2026-09-01");
    await seedCsv(s, admin, { content: file(`2026/09/03;-50,00;${CHECKING};${SAVINGS};KAISA ESIMERKKI;SÄÄSTÖ;;EUR`, `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`), accountName: "Käyttötili" });
    expect(((await admin.call("GET", "/api/transactions?limit=50")).body.items as { merchant: string; category: string }[]).find((t) => t.merchant === "Kaisa Esimerkki")?.category).toBe("savings");
    expect(names(await list(admin))).toEqual(["Lidl"]);
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Kaisa Esimerkki", category: "shopping" })).status).toBe(200);
    expect(names(await list(admin)).sort()).toEqual(["Kaisa Esimerkki", "Lidl"]);
  });

  it("keeps a brand that shares a word with a household person: only a whole name is left out", async () => {
    const { admin, s } = await setupApp();
    await s.agreements.replaceMembers([{ id: "m1", name: "Elisa Maria Esimerkki", isNew: true }], "2026-09-01");
    await seedCsv(s, admin, { content: file(`2026/09/03;-50,00;${CHECKING};;;ELISA OYJ;;EUR`, `2026/09/04;-20,00;${CHECKING};${SAVINGS};ESIMERKKI MARIA ELISA;SÄÄSTÖ;;EUR`), accountName: "Käyttötili" });
    expect(names(await list(admin))).toEqual(["Elisa"]);
  });

  it("lists the user's merchants, biggest spending first", async () => {
    const { admin } = await withData();
    const items = await list(admin);
    expect(await months(admin)).toBe(1);
    // twelve months to the last complete month before the clock's (Oct 2025 to Sep 2026): September is the last, the running October is not in them
    const sept = (cents: number) => [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, cents];
    // the six months to September against the six before: all of September's money out is in the later half; the colour is the category's place by spending
    expect(items.map((m) => m.trendChangeCents)).toEqual([null, null, null, null]);
    const tints = items.map((m) => m.tint);
    expect(tints.every((n) => n !== null && n >= 1 && n <= 6)).toBe(true);
    // two merchants in one category share its colour
    expect(tints[2]).toBe(tints[3]);
    expect(tints[1]).not.toBe(tints[2]);
    expect(items.map(({ tint: _tint, trendChangeCents: _change, ...m }: Record<string, unknown>) => m)).toEqual([
      { merchant: "Lidl", category: "groceries", count: 3, totalCents: 7215, inCents: 0, monthlyCents: null, trendCents: sept(7215), lastDate: "2026-09-14", rule: null, otherCategories: [] },
      { merchant: "Qwerty Puoti", category: "shopping", count: 1, totalCents: 5550, inCents: 0, monthlyCents: null, trendCents: sept(5550), lastDate: "2026-09-10", rule: null, otherCategories: [] },
      { merchant: "Xyzzy Tuntematon", category: "restaurants", count: 3, totalCents: 4200, inCents: 3500, monthlyCents: null, trendCents: sept(4200), lastDate: "2026-09-20", rule: null, otherCategories: [{ category: "shopping", count: 1, totalCents: 3000, inCents: 0 }, { category: "reimbursements", count: 1, totalCents: 0, inCents: 3500 }] },
      { merchant: "Kärkkäinen", category: "restaurants", count: 1, totalCents: 700, inCents: 0, monthlyCents: null, trendCents: sept(700), lastDate: "2026-09-15", rule: null, otherCategories: [] },
    ]);
  });

  it("filters by category and by the folded name, and limits the list", async () => {
    const { admin } = await withData();
    expect(names(await list(admin, "?category=groceries"))).toEqual(["Lidl"]);
    expect(names(await list(admin, "?category=restaurants"))).toEqual(["Xyzzy Tuntematon", "Kärkkäinen"]);
    expect(await list(admin, "?category=no_such_category")).toEqual([]);
    for (const q of ["karkkainen", "KÄRKKÄINEN", "kärk"]) expect(names(await list(admin, `?q=${encodeURIComponent(q)}`)), q).toEqual(["Kärkkäinen"]);
    expect(names(await list(admin, "?q=tikkurila&category=other"))).toEqual([]);
    // q matches the merchant name only
    expect(await list(admin, "?q=lasku")).toEqual([]);

    expect(names(await list(admin, "?limit=2"))).toEqual(["Lidl", "Qwerty Puoti"]);
    expect(await list(admin, "?limit=0")).toHaveLength(1);
    expect(await list(admin, "?limit=100000")).toHaveLength(4);
    expect((await admin.call("GET", "/api/merchants?limit=abc")).status).toBe(400);
  });

  it("names the category most of a merchant's rows are in", async () => {
    const { admin } = await withData();
    const rows = (await admin.call("GET", "/api/transactions?merchant=Lidl")).body.items;
    await admin.call("PATCH", `/api/transactions/${rows[0].id}`, { category: "shopping" });
    // the total covers all three rows, so the one in another category is named with its share
    expect(await one(admin, "Lidl")).toMatchObject({ category: "groceries", count: 3, totalCents: 7215, otherCategories: [{ category: "shopping", count: 1, totalCents: 800, inCents: 0 }] });
  });

  it("names the category a merchant is paid in, not the one of a payment that came back, when the counts tie", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content: file(`2026/09/10;-157,68;${CHECKING};;;VEROHALLINTO;;EUR`, `2026/09/11;158,61;;${CHECKING};;VEROHALLINTO;;EUR`), accountName: "Käyttötili" });
    expect(await one(admin, "Verohallinto")).toMatchObject({ category: "taxes", count: 2, inCents: 15861 });
  });

  it("leaves transfers out", async () => {
    const { admin, s } = await setupApp();
    const rows = [
      file(`2026/09/16;-300,00;${CHECKING};${SAVINGS};LAAKSONEN MIKKO JA ANNA;OMA SIIRTO;;EUR`, `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`),
      file(`2026/09/16;300,00;${CHECKING};${SAVINGS};LAAKSONEN MIKKO JA ANNA;OMA SIIRTO;;EUR`, `2025/12/31;12,40;;${SAVINGS};;KORKO;;EUR`),
    ];
    await seedCsv(s, admin, { content: rows[0]!, accountName: "Käyttötili" });
    await seedCsv(s, admin, { content: rows[1]!, accountName: "Säästötili" });
    const transfers: { merchant: string }[] = (await admin.call("GET", "/api/transactions?limit=50")).body.items.filter((t: { isTransfer: boolean }) => t.isTransfer);
    expect(transfers.length).toBeGreaterThan(0);
    const listed = names(await list(admin));
    expect(listed).toContain("Lidl");
    for (const t of transfers) expect(listed).not.toContain(t.merchant);
  });

  it("shows only the user's own merchants, shared accounts included", async () => {
    const { admin, member } = await withData();
    const eero = await member("eero");
    expect(await list(eero)).toEqual([]);
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    expect(await list(eero)).toEqual([]);
    expect(await list(eero, "?scope=household")).toEqual([]);
    expect(await list(admin)).toHaveLength(4);
  });
});

describe("GET /api/merchants/one", () => {
  it("tells a payee's months and rows, and the price steps of one paid once a month", async () => {
    const { admin, s } = await setupApp();
    const rows = [["05", "29,90"], ["06", "29,90"], ["07", "29,90"], ["08", "29,90"], ["09", "34,90"], ["10", "34,90"]].map(([m, sum]) => `2026/${m}/03;-${sum};${CHECKING};;;NETFLIX;;EUR`);
    await seedCsv(s, admin, { content: file(...rows, `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`), accountName: "Käyttötili" });
    const page = (await admin.call("GET", "/api/merchants/one?merchant=Netflix")).body.page;
    expect(page.rows.map((r: { cents: number }) => r.cents)).toEqual([2990, 2990, 2990, 2990, 3490, 3490]);
    expect(page.yearCents).toBe(18940);
    expect(page.monthly).toEqual({ months: 6, steps: [{ date: "2026-05-03", cents: 2990 }, { date: "2026-09-03", cents: 3490 }] });
    expect((await admin.call("GET", "/api/merchants/one?merchant=Lidl")).body.page.monthly).toBeNull();
  });
});

// Lidl in May, July and September, a kiosk every second week of the last two months: the first has a period to choose, the second is a habit
const spread = file(
  `2026/05/10;-30,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/07/12;-60,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/05;-90,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/08/02;-4,20;${CHECKING};;;R-KIOSKI;;EUR`,
  `2026/08/15;-6,10;${CHECKING};;;R-KIOSKI;;EUR`,
  `2026/08/29;-3,80;${CHECKING};;;R-KIOSKI;;EUR`,
  `2026/09/12;-5,50;${CHECKING};;;R-KIOSKI;;EUR`,
  `2026/09/26;-4,90;${CHECKING};;;R-KIOSKI;;EUR`,
  `2026/10/05;-6,00;${CHECKING};;;R-KIOSKI;;EUR`,
);
async function withSpread() {
  const app = await setupApp();
  expect((await seedCsv(app.s, app.admin, { content: spread, accountName: "Käyttötili" })).status).toBe(200);
  return app;
}

describe("GET /api/merchants for a period", () => {
  it("adds up only the rows of the period, and Kuussa is the complete months whatever the period", async () => {
    const { admin } = await withSpread();
    // the history starts on 10.5. and today is in October: June to September are the complete months
    expect(await months(admin)).toBe(4);
    // May's 30 € is in a month the history does not cover from the 1st, and Lidl is paid in two of the four months: no figure per month
    expect(await one(admin, "Lidl")).toMatchObject({ count: 3, totalCents: 18000, monthlyCents: null, lastDate: "2026-09-05" });

    const q = "?from=2026-07-01&to=2026-09-30";
    expect(await months(admin, q)).toBe(4);
    expect((await list(admin, q)).find((i) => i.merchant === "Lidl")).toMatchObject({ count: 2, totalCents: 15000, monthlyCents: null });
    // a merchant with no row in the period is not listed
    expect(names(await list(admin, "?from=2026-05-01&to=2026-05-31"))).toEqual(["Lidl"]);
  });

  it("answers an empty period with no merchants", async () => {
    const { admin } = await withSpread();
    expect(await list(admin, "?from=2020-01-01&to=2020-12-31")).toEqual([]);
    expect(await months(admin, "?from=2020-01-01&to=2020-12-31")).toBe(4);
    expect(await list(admin, "?from=2026-09-30&to=2026-09-01")).toEqual([]);
  });

  it("refuses a date that is none", async () => {
    const { admin } = await withSpread();
    for (const q of ["?from=yesterday", "?to=2026-02-30", "?from=2026-1-1"]) expect((await admin.call("GET", `/api/merchants${q}`)).status, q).toBe(400);
  });

  it("keeps a merchant that is only paid, with no figure per month", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content: file(`2026/09/01;2500,00;;${CHECKING};ACME OY;PALKKA;;EUR`), accountName: "Käyttötili" });
    expect(await list(admin)).toMatchObject([{ inCents: 250000, totalCents: 0, monthlyCents: null }]);
  });

  it("gives a figure per month only to a merchant paid in at least three of the complete months", async () => {
    const { admin, s } = await setupApp();
    // the history starts on 10.5. and today is in October: June to September are the complete months
    await seedCsv(s, admin, {
      content: file(
        `2026/05/10;-30,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
        `2026/06/20;-30,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
        `2026/07/12;-60,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
        `2026/09/05;-90,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
        `2026/08/10;-1329,90;${CHECKING};;;SOFA OY;;EUR`,
      ),
      accountName: "Käyttötili",
    });
    // 30 + 60 + 90 € in three months, over the four months: 45 €
    expect(await one(admin, "Lidl")).toMatchObject({ count: 4, totalCents: 21000, monthlyCents: 4500 });
    // one purchase of 1 329,90 € is not 332,48 € a month
    expect((await list(admin)).find((i) => i.totalCents === 132990)).toMatchObject({ count: 1, monthlyCents: null });
  });

  it("leaves the payment of a card bill out: it is no merchant", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content: file(`2026/09/18;-120,00;${CHECKING};;;KORTTILASKU;;EUR`, `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`), accountName: "Käyttötili" });
    const rows = (await admin.call("GET", "/api/transactions?limit=50")).body.items as { category: string }[];
    expect(rows.some((t) => t.category === "card_bill"), "the bill is a card bill").toBe(true);
    expect(names(await list(admin))).toEqual(["Lidl"]);
  });
});

describe("GET /api/merchants?habit=1 (Arkiostot)", () => {
  it("keeps the merchants the recurring detection calls everyday purchases", async () => {
    const { admin } = await withSpread();
    const recurring = (await admin.call("GET", "/api/recurring")).body.series as { merchant: string; kind: string; active: boolean }[];
    const habits = recurring.filter((r) => r.kind === "habit" && r.active).map((r) => r.merchant);
    expect(habits).toEqual(["R-Kioski"]);
    expect(names(await list(admin, "?habit=1"))).toEqual(habits);
    expect(names(await list(admin))).toEqual(expect.arrayContaining(["Lidl", "R-Kioski"]));
  });

  it("combines with a period, a category and a name, and shows the series' own Kuussa", async () => {
    const { admin } = await withSpread();
    const kiosk = (await list(admin, "?habit=1&from=2026-08-01&to=2026-09-30"))[0]!;
    const series = ((await admin.call("GET", "/api/recurring")).body.series as { merchant: string; active: boolean; monthlyCents: number }[]).find((r) => r.merchant === "R-Kioski" && r.active)!;
    // 4,20 + 6,10 + 3,80 + 5,50 + 4,90 in the period; per month what the series costs, as on Laskut
    expect(kiosk).toMatchObject({ merchant: "R-Kioski", count: 5, totalCents: 2450, monthlyCents: series.monthlyCents });
    expect(series.monthlyCents).toBeGreaterThan(0);
    expect(await list(admin, "?habit=1&category=no_such_category")).toEqual([]);
    expect(names(await list(admin, "?habit=1&q=kioski"))).toEqual(["R-Kioski"]);
    expect(await list(admin, "?habit=1&q=lidl")).toEqual([]);
  });

  it("takes nothing but 1, and reads only the user's own series", async () => {
    const { admin, member } = await withSpread();
    expect((await admin.call("GET", "/api/merchants?habit=true")).status).toBe(400);
    expect((await admin.call("GET", "/api/merchants?habit=")).status).toBe(200);
    const eero = await member("eero");
    expect(await list(eero, "?habit=1")).toEqual([]);
  });
});

describe("PUT /api/merchants/category", () => {
  it("does not know a merchant that only has transfer rows", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content: file(`2026/09/16;-300,00;${CHECKING};${SAVINGS};LAAKSONEN MIKKO JA ANNA;OMA SIIRTO;;EUR`), accountName: "Käyttötili" });
    await seedCsv(s, admin, { content: file(`2026/09/16;300,00;${CHECKING};${SAVINGS};LAAKSONEN MIKKO JA ANNA;OMA SIIRTO;;EUR`), accountName: "Säästötili" });
    const transfer = (await admin.call("GET", "/api/transactions?limit=50")).body.items.find((t: { isTransfer: boolean }) => t.isTransfer);
    expect(transfer).toBeDefined();
    const r = await admin.call("PUT", "/api/merchants/category", { merchant: transfer.merchant, category: "shopping" });
    expect(r.status).toBe(400);
  });

  it("moves every row of the merchant and keeps the choice as a rule", async () => {
    const { admin, s } = await withData();
    const r = await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" });
    expect(r).toMatchObject({ status: 200, body: { changed: 3 } });

    const rules = (await admin.call("GET", "/api/rules")).body.rules;
    expect(rules).toMatchObject([{ field: "merchant_exact", pattern: "Lidl", category: "shopping", priority: 5 }]);
    expect(await one(admin, "Lidl")).toMatchObject({ category: "shopping", rule: { id: rules[0].id, category: "shopping" } });

    // a row that comes in later follows the rule
    const more = file(`2026/09/18;-9,00;${CHECKING};;;LIDL TIKKURILA;;EUR`);
    await seedCsv(s, admin, { content: more, accountName: "Toinen tili" });
    expect(await one(admin, "Lidl")).toMatchObject({ category: "shopping", count: 4 });
  });

  it("a second choice replaces the first, the same choice changes nothing", async () => {
    const { admin, s, adminId } = await withData();
    await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" });
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" })).body.changed).toBe(0);
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "restaurants" })).body.changed).toBe(3);
    expect(await s.finance(adminId).ruleCount()).toBe(1);
    expect(await one(admin, "Lidl")).toMatchObject({ category: "restaurants", rule: { category: "restaurants" } });
  });

  it("keeps rows the user set by hand one by one", async () => {
    const { admin } = await withData();
    const rows = (await admin.call("GET", "/api/transactions?merchant=Lidl")).body.items;
    await admin.call("PATCH", `/api/transactions/${rows[0].id}`, { category: "restaurants" });
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" })).body.changed).toBe(2);
    const after = (await admin.call("GET", "/api/transactions?merchant=Lidl")).body.items;
    expect(after.filter((t: { categorySource: string }) => t.categorySource === "user").map((t: { category: string }) => t.category)).toEqual(["restaurants"]);
    expect(after.filter((t: { category: string }) => t.category === "shopping")).toHaveLength(2);
  });

  it("refuses bad input", async () => {
    const { admin } = await withData();
    const put = (payload: unknown) => admin.call("PUT", "/api/merchants/category", payload);
    for (const payload of [
      { merchant: "Lidl", category: "no_such_category" },
      { merchant: "Lidl", category: 5 },
      { merchant: "Lidl" },
      { category: "shopping" },
      { merchant: "", category: "shopping" },
      { merchant: 5, category: "shopping" },
      { merchant: "x".repeat(201), category: "shopping" },
      { merchant: "Lidl", category: "shopping", priority: 1 },
      { merchant: "Lidl", category: "shopping", userId: "someone" },
      [],
    ]) {
      expect((await put(payload)).status, JSON.stringify(payload)).toBe(400);
    }
    expect((await admin.call("PUT", "/api/merchants/category", undefined)).status).toBe(400);
    // a name that is none of the user's merchants would only use up a rule
    expect(await put({ merchant: "Ei Tällaista Kauppiasta", category: "shopping" })).toMatchObject({ status: 400, body: { error: "Kauppiasta ei löydy." } });
    expect((await admin.call("GET", "/api/rules")).body.rules).toEqual([]);
  });

  it("needs the CSRF header and a signed-in user", async () => {
    const { admin, client } = await withData();
    const payload = { merchant: "Lidl", category: "shopping" };
    expect((await admin.call("PUT", "/api/merchants/category", payload, { "X-Requested-With": "" })).status).toBe(403);
    expect((await client().call("PUT", "/api/merchants/category", payload)).status).toBe(401);
    expect((await client().call("GET", "/api/merchants")).status).toBe(401);
  });

  it("counts toward the rule cap, but replacing a merchant's own rule does not", async () => {
    const { admin, s, adminId } = await withData();
    const repo = s.finance(adminId);
    for (let i = 0; i < 299; i++) await repo.addRule({ field: "description", pattern: `SAANTO ${i}`, category: "other", priority: 10 });
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" })).status).toBe(200);
    expect(await repo.ruleCount()).toBe(300);

    expect((await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "restaurants" })).status).toBe(200);
    const refused = await admin.call("PUT", "/api/merchants/category", { merchant: "Qwerty Puoti", category: "shopping" });
    expect(refused).toMatchObject({ status: 400, body: { error: "Sääntöjä voi olla enintään 300." } });
    expect(await repo.ruleCount()).toBe(300);
    expect((await one(admin, "Qwerty Puoti"))?.rule).toBeNull();
  });

  it("touches only the signed-in user's rows and rules", async () => {
    const { admin, member, s, adminId } = await withData();
    const eero = await member("eero");
    await seedCsv(s, eero, { content: file(`2026/09/05;-10,00;${CHECKING};;;LIDL TIKKURILA;;EUR`), accountName: "Eeron tili" });

    // Eero cannot set a rule for a name only Aino has
    const notHis = await eero.call("PUT", "/api/merchants/category", { merchant: "Qwerty Puoti", category: "shopping" });
    expect(notHis.status).toBe(400);
    expect(await s.finance(eero.id).listRules()).toEqual([]);

    // a name both have, each rule and each row stays with its owner
    await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" });
    expect(await one(eero, "Lidl")).toMatchObject({ category: "groceries", rule: null });
    await eero.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "restaurants" });
    expect(await one(admin, "Lidl")).toMatchObject({ category: "shopping", rule: { category: "shopping" } });
    expect(await s.finance(adminId).ruleCount()).toBe(1);

    // removing Eero's rule leaves Aino's
    await eero.call("DELETE", "/api/merchants/rule", { merchant: "Lidl" });
    expect(await one(admin, "Lidl")).toMatchObject({ category: "shopping", rule: { category: "shopping" } });
    expect(await one(eero, "Lidl")).toMatchObject({ category: "groceries", rule: null });
  });
});

describe("DELETE /api/merchants/rule", () => {
  it("takes the merchant back to automatic", async () => {
    const { admin } = await withData();
    await admin.call("PUT", "/api/merchants/category", { merchant: "Lidl", category: "shopping" });
    const r = await admin.call("DELETE", "/api/merchants/rule", { merchant: "Lidl" });
    expect(r).toMatchObject({ status: 200, body: { changed: 3 } });
    expect(await one(admin, "Lidl")).toMatchObject({ category: "groceries", rule: null });
    expect((await admin.call("GET", "/api/rules")).body.rules).toEqual([]);
    // nothing left to remove
    expect((await admin.call("DELETE", "/api/merchants/rule", { merchant: "Lidl" })).body).toEqual({ changed: 0 });
  });

  it("removes the older whole-word rule for exactly this name too, and no other rule", async () => {
    const { admin, s, adminId } = await withData();
    const repo = s.finance(adminId);
    await repo.addRule({ field: "merchant", pattern: "Lidl", category: "shopping", priority: 10 });
    await repo.addRule({ field: "merchant_exact", pattern: "Lidl Tikkurila", category: "restaurants", priority: 5 });
    await repo.addRule({ field: "merchant", pattern: "Qwerty", category: "restaurants", priority: 10 });
    await repo.addRule({ field: "description", pattern: "Lidl", category: "restaurants", priority: 10 });
    expect(await one(admin, "Lidl")).toMatchObject({ rule: { category: "shopping" } });

    await admin.call("DELETE", "/api/merchants/rule", { merchant: "Lidl" });
    expect((await repo.listRules()).map((r) => `${r.field}:${r.pattern}`)).toEqual(["merchant_exact:Lidl Tikkurila", "merchant:Qwerty", "description:Lidl"]);
  });

  it("refuses bad input", async () => {
    const { admin } = await withData();
    for (const payload of [{}, { merchant: "" }, { merchant: 5 }, { merchant: "x".repeat(201) }, { merchant: "Lidl", category: "shopping" }]) {
      expect((await admin.call("DELETE", "/api/merchants/rule", payload)).status, JSON.stringify(payload)).toBe(400);
    }
    expect((await admin.call("DELETE", "/api/merchants/rule")).status).toBe(400);
  });
});

describe("GET /api/merchants/siblings", () => {
  const siblings = async (c: Client, merchant: string, category = "shopping") => ((await c.call("GET", `/api/merchants/siblings?merchant=${encodeURIComponent(merchant)}&category=${category}`)).body.items as { merchant: string }[]).map((i) => i.merchant).sort();

  it("offers own namesakes only, and none set by hand, ruled, mixed or shaped like a person", async () => {
    const { admin, member, s } = await setupApp();
    const row = (name: string, day: string) => `2026/09/${day};-10,00;${CHECKING};;;${name};;EUR`;
    await seedCsv(s, admin, {
      content: file(row("ZZQUX BAKERY ONE", "01"), row("ZZQUX BAKERY TWO", "02"), row("ZZQUX BAKERY THREE", "03"), row("ZZQUX BAKERY FOUR", "04"), row("AMAZON PRIME", "05"), row("AMAZON MKTPLACE ZZ", "06"), `2026/09/07;-50,00;${CHECKING};FI49 5000 9420 0287 31;MAIJA NIEMINEN;;;EUR`, `2026/09/08;-50,00;${CHECKING};FI21 1234 5600 0007 85;MAIJA VIRTANEN;;;EUR`),
      accountName: "Käyttötili",
    });
    const eero = await member("eero");
    await seedCsv(s, eero, { content: file(row("ZZQUX BAKERY FIVE", "05")), accountName: "Eeron tili" });
    const [kamppi, itis, oulu, turku, amazon] = ["Zzqux Bakery One", "Zzqux Bakery Two", "Zzqux Bakery Three", "Zzqux Bakery Four", "Amazon Prime"] as const;

    // a namesake with a rule and one with a row set by hand are left alone, and Eero's namesake is not Aino's to offer
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: oulu, category: "restaurants" })).status).toBe(200);
    const turkuRow = ((await admin.call("GET", "/api/transactions?limit=50")).body.items as { id: string; merchant: string }[]).find((t) => t.merchant === turku)!;
    await admin.call("PATCH", `/api/transactions/${turkuRow.id}`, { category: "restaurants" });
    expect(await siblings(admin, kamppi)).toEqual([itis]);
    expect((await admin.call("GET", `/api/merchants/siblings?merchant=${encodeURIComponent(kamppi)}&category=shopping`)).body.totalCents).toBe(1000);

    // a namesake already in the category is not offered again
    await admin.call("PUT", "/api/merchants/category", { merchant: itis, category: "shopping" });
    expect(await siblings(admin, kamppi)).toEqual([]);

    // a mixed merchant, a person's name have none, an unknown category is refused
    expect(await siblings(admin, amazon)).toEqual([]);
    expect(await siblings(admin, "Maija Nieminen")).toEqual([]);
    expect((await admin.call("GET", `/api/merchants/siblings?merchant=${encodeURIComponent(kamppi)}&category=nope`)).status).toBe(400);
  });
});

describe("GET /api/merchants/preview", () => {
  it("counts the own rows a merchant rule would move, none set by hand and none of another user", async () => {
    const { admin, member, s } = await setupApp();
    const row = (day: string) => `2026/09/${day};-10,00;${CHECKING};;;ZZPREV KIOSKI;;EUR`;
    await seedCsv(s, admin, { content: file(row("01"), row("02"), row("03")), accountName: "Käyttötili" });
    await seedCsv(s, await member("eero"), { content: file(row("04")), accountName: "Eeron tili" });
    const name = "Zzprev Kioski";
    const count = async (query: string) => (await admin.call("GET", `/api/merchants/preview?merchant=${encodeURIComponent(name)}${query}`)).body.count;
    expect(await count("&category=restaurants")).toBe(3);
    expect(await count("")).toBe(3);

    // a row set by hand keeps its category
    const rows = (await admin.call("GET", "/api/transactions?limit=50")).body.items as { id: string; merchant: string }[];
    await admin.call("PATCH", `/api/transactions/${rows.find((t) => t.merchant === name)!.id}`, { category: "restaurants" });
    expect(await count("&category=restaurants")).toBe(2);
    // once the rule is made, nothing is left to move
    expect((await admin.call("PUT", "/api/merchants/category", { merchant: name, category: "shopping" })).status).toBe(200);
    expect(await count("&category=shopping")).toBe(0);
    expect(await count("")).toBe(2);
    expect((await admin.call("GET", `/api/merchants/preview?merchant=${encodeURIComponent(name)}&category=nope`)).status).toBe(400);
  });
});
