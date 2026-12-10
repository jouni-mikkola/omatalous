import { describe, expect, it } from "vitest";
import { runUpgradeTasks } from "../src/services/upgrade.ts";
import { seedCsv } from "./csv-seed.ts";
import { setupApp } from "./helpers.ts";

const HEADER = "Kirjauspäivä;Määrä;Maksaja;Maksunsaaja;Nimi;Otsikko;Viitenumero;Valuutta";
const OWN = "FI12 1234 5600 0785 41";
const file = (...rows: string[]) => [HEADER, ...rows].join("\n");

type Tx = { id: string; merchant: string; category: string; categorySource: string };

describe("merchants nothing categorised", () => {
  const content = file(
    `2026/09/20;-12,00;${OWN};;;XYZZY TUNTEMATON;;EUR`,
    `2026/09/02;-30,00;${OWN};;;XYZZY TUNTEMATON;;EUR`,
    `2026/09/10;-55,50;${OWN};;;QWERTY PUOTI;;EUR`,
    `2026/09/05;-44,15;${OWN};;;LIDL TIKKURILA;;EUR`,
    // money in is not spending
    `2026/09/06;35,00;;${OWN};;XYZZY TUNTEMATON;;EUR`,
  );

  it("lists the user's own uncategorised spending per merchant, biggest first", async () => {
    const { admin, s, member } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const { body } = await admin.call("GET", "/api/merchants/uncategorised");
    expect(body).toEqual({
      items: [
        { merchant: "Qwerty Puoti", totalCents: 5550, count: 1, lastDate: "2026-09-10" },
        { merchant: "Xyzzy Tuntematon", totalCents: 4200, count: 2, lastDate: "2026-09-20" },
      ],
      count: 2,
      totalCents: 9750,
    });

    // another member sees none of it, not even with the account shared
    const eero = await member("eero");
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    expect((await eero.call("GET", "/api/merchants/uncategorised")).body).toEqual({ items: [], count: 0, totalCents: 0 });
    expect((await eero.call("GET", "/api/merchants/uncategorised?scope=household")).body).toEqual({ items: [], count: 0, totalCents: 0 });

    // a rule for the merchant takes it off the list
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Qwerty Puoti", category: "shopping" });
    expect((await admin.call("GET", "/api/merchants/uncategorised")).body.items.map((i: { merchant: string }) => i.merchant)).toEqual(["Xyzzy Tuntematon"]);
  });
});

describe("the rule a row's category came from", () => {
  it("names the user's own rule on the rows it decided, and on no other", async () => {
    const { admin, s, member } = await setupApp();
    await seedCsv(s, admin, { content: file(`2026/09/10;-55,50;${OWN};;;QWERTY PUOTI;;EUR`, `2026/09/05;-44,15;${OWN};;;LIDL TIKKURILA;;EUR`), accountName: "Käyttötili" });
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Qwerty", category: "shopping" });
    type Row = Tx & { ownRule?: { field: string; pattern: string } };
    const rows = async (c: typeof admin, scope = "") => (await c.call("GET", `/api/transactions${scope}`)).body.items as Row[];
    const mine = await rows(admin);
    expect(mine.find((t) => t.merchant === "Qwerty Puoti")).toMatchObject({ category: "shopping", categorySource: "rule", ownRule: { field: "merchant", pattern: "Qwerty" } });
    // a rule of the app took the grocery row: no rule of the user's is named
    expect(mine.find((t) => t.merchant !== "Qwerty Puoti")).not.toHaveProperty("ownRule");
    // read again from what the context kept, then a new rule replaces the context and the row's answer
    expect(await rows(admin)).toEqual(mine);
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Lidl", category: "groceries" });
    expect((await rows(admin)).find((t) => t.merchant !== "Qwerty Puoti")).toMatchObject({ ownRule: { field: "merchant", pattern: "Lidl" } });

    // a member who sees the account shared does not read the owner's rules
    const eero = await member("eero");
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    const shared = await rows(eero, "?scope=household");
    expect(shared.length).toBe(2);
    for (const t of shared) {
      expect(t).not.toHaveProperty("ownRule");
      expect(t).not.toHaveProperty("builtinWord");
    }
  });
});

describe("transaction search", () => {
  const content = file(
    `2026/09/20;-12,00;${OWN};;KÄRKKÄINEN TMI;LASKU;;EUR`,
    `2026/09/19;-30,00;${OWN};;;SÖDERSTRÖMIN KUKKA;;EUR`,
    `2026/09/18;-5,00;${OWN};;;ÅLANDSBANKEN MAKSU;;EUR`,
    `2026/09/17;-7,00;${OWN};;;K-MARKET TIKKURILA;;EUR`,
  );
  const search = async (c: { call: (m: string, p: string) => Promise<{ body: { items: Tx[] } }> }, q: string, scope = "") =>
    (await c.call("GET", `/api/transactions?q=${encodeURIComponent(q)}${scope}`)).body.items.map((t) => t.merchant).sort();

  it("ignores case and the dots of ä, ö and å", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    for (const q of ["kärkkäinen", "KÄRKKÄINEN", "Karkkainen", "kÄrKkAiNeN tmi"]) expect(await search(admin, q), q).toEqual(["Kärkkäinen"]);
    for (const q of ["söderström", "SODERSTROM", "Söder"]) expect(await search(admin, q), q).toEqual(["Söderströmin Kukka"]);
    for (const q of ["ålandsbanken", "ALANDS", "Åland"]) expect((await search(admin, q)).length, q).toBe(1);
    expect(await search(admin, "lasku")).toEqual(["Kärkkäinen"]); // the description counts too
    expect(await search(admin, "k-market")).toHaveLength(1);
    // LIKE wildcards are plain characters
    expect(await search(admin, "%")).toEqual([]);
    expect(await search(admin, "_")).toEqual([]);
    expect(await search(admin, "K_MARKET")).toEqual([]);
  });

  it("finds only the user's own rows, plus shared accounts in the household view", async () => {
    const { admin, s, member } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const eero = await member("eero");
    expect(await search(eero, "kärkkäinen")).toEqual([]);
    expect(await search(eero, "kärkkäinen", "&scope=household")).toEqual([]);
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    expect(await search(eero, "kärkkäinen")).toEqual([]);
    expect(await search(eero, "KARKKAINEN", "&scope=household")).toEqual(["Kärkkäinen"]);
  });

  it("a query that reads as a euro amount also finds the amount", async () => {
    const { admin, s } = await setupApp();
    const rows = file(
      `2026/09/05;-142,30;${OWN};;;XYZZY VAKUUTUS;;EUR`,
      `2026/09/06;142,30;;${OWN};;QWERTY PALAUTUS;;EUR`,
      `2026/09/07;-142,00;${OWN};;;KÄRKKÄINEN TMI;;EUR`,
      `2026/09/08;-1250,00;${OWN};;;SÖDERSTRÖMIN KUKKA;;EUR`,
      `2026/09/09;-14,23;${OWN};;;K-MARKET TIKKURILA;;EUR`,
    );
    await seedCsv(s, admin, { content: rows, accountName: "Käyttötili" });
    const amounts = async (q: string) =>
      ((await admin.call("GET", `/api/transactions?q=${encodeURIComponent(q)}`)).body.items as { amountCents: number }[]).map((t) => t.amountCents).sort((a, b) => a - b);
    for (const q of ["142,30", "142.30", "142,3", " 142,30 € "]) expect(await amounts(q), q).toEqual([-14230, 14230]);
    // a sign picks money out or in; whole euros find every amount of that euro
    expect(await amounts("-142,30")).toEqual([-14230]);
    expect(await amounts("+142,30")).toEqual([14230]);
    expect(await amounts("142")).toEqual([-14230, -14200, 14230]);
    expect(await amounts("1 250")).toEqual([-125000]);
    expect(await amounts("1250,00 eur")).toEqual([-125000]);
    // text still matches as text, and what is no amount stays text
    expect(await amounts("kukka")).toEqual([-125000]);
    expect(await amounts("142,301")).toEqual([]);
  });

  it("rows stored before the search text existed are filled in by the upgrade", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    await s.db.run("UPDATE transactions SET search_text = ''");
    expect(await search(admin, "kärkkäinen")).toEqual([]);
    await runUpgradeTasks(s, "test-build");
    expect(await search(admin, "kärkkäinen")).toEqual(["Kärkkäinen"]);
  });
});

describe("transaction paging", () => {
  const content = file(
    `2026/09/20;-12,00;${OWN};;;XYZZY TUNTEMATON;;EUR`,
    `2026/09/10;-55,50;${OWN};;;QWERTY PUOTI;;EUR`,
    `2026/09/02;-30,00;${OWN};;;XYZZY TUNTEMATON;;EUR`,
  );

  it.each(["offset=1e300", "offset=9007199254740993", "limit=1e300"])("%s is a 400, not a database error", async (query) => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const r = await admin.call("GET", `/api/transactions?${query}`);
    expect(r).toMatchObject({ status: 400, body: { messageCode: "check.number" } });
  });

  it("an offset inside the range still pages", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const ids = async (query: string): Promise<string[]> => {
      const r = await admin.call("GET", `/api/transactions?${query}`);
      expect(r.status).toBe(200);
      return (r.body.items as Tx[]).map((t) => t.id);
    };
    const all = await ids("limit=50");
    expect(all).toHaveLength(3);
    expect(await ids("limit=50&offset=1")).toEqual(all.slice(1));
    expect(await ids("limit=1&offset=2")).toEqual(all.slice(2));
    expect(await ids("limit=50&offset=9007199254740991")).toEqual([]);
  });

  it("the largest offset is an empty page in the household view too, where each side is cut at limit + offset", async () => {
    const { admin, s, member } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const eero = await member("eero");
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    const page = (query: string) => eero.call("GET", `/api/transactions?scope=household&${query}`);
    expect((await page("limit=50")).body.items).toHaveLength(3);
    expect((await page("limit=50&offset=1")).body.items).toHaveLength(2);
    expect(await page("limit=50&offset=9007199254740991")).toMatchObject({ status: 200, body: { items: [] } });
  });
});

describe("all of this merchant", () => {
  const content = file(
    `2026/09/20;-25,00;${OWN};;MATTI MEIKÄLÄINEN;;;EUR`,
    `2026/09/12;-25,00;${OWN};;MATTI MEIKÄLÄINEN;;;EUR`,
    `2026/09/02;-10,00;${OWN};;MATTI MEIKÄLÄINEN;;;EUR`,
    `2026/09/15;-15,00;${OWN};;;MOBILEPAY MATTI MEIKÄLÄINEN;;EUR`,
  );

  it("makes an exact-name rule and tells how many rows changed", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const rows = async (): Promise<Tx[]> => (await admin.call("GET", "/api/transactions?limit=50")).body.items;
    const before = await rows();
    const matti = before.filter((t) => t.merchant === "Matti Meikäläinen");
    const mobilepay = before.find((t) => t.merchant === "Mobilepay Matti Meikäläinen")!;
    expect(matti).toHaveLength(3);

    const r = await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "gifts_donations", createRule: true });
    expect(r.status).toBe(200);
    expect(r.body.transaction).toMatchObject({ id: matti[0]!.id, category: "gifts_donations", categorySource: "user" });
    expect(r.body.changed).toBe(3);
    expect((await admin.call("GET", "/api/rules")).body.rules).toMatchObject([{ field: "merchant_exact", pattern: "Matti Meikäläinen", category: "gifts_donations" }]);

    const after = await rows();
    expect(after.filter((t) => t.merchant === "Matti Meikäläinen").every((t) => t.category === "gifts_donations")).toBe(true);
    // a longer name that contains it is another merchant
    expect(after.find((t) => t.id === mobilepay.id)).toMatchObject({ category: mobilepay.category, categorySource: mobilepay.categorySource });

    // choosing again replaces the rule; the row picked by hand before keeps its own choice
    const again = await admin.call("PATCH", `/api/transactions/${matti[1]!.id}`, { category: "shopping", createRule: true });
    expect(again.body.changed).toBe(2);
    expect((await rows()).find((t) => t.id === matti[0]!.id)).toMatchObject({ category: "gifts_donations", categorySource: "user" });
    expect((await admin.call("GET", "/api/rules")).body.rules).toMatchObject([{ field: "merchant_exact", category: "shopping" }]);
    expect((await admin.call("PATCH", `/api/transactions/${matti[1]!.id}`, { category: "shopping", createRule: true })).body.changed).toBe(0);
  });

  it("wins over a broader rule made earlier, and replaces an old whole-word rule for the same name", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    await admin.call("POST", "/api/rules", { field: "any", pattern: "Meikäläinen", category: "education" });
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Matti Meikäläinen", category: "kids" });
    const matti = (await admin.call("GET", "/api/transactions?merchant=Matti%20Meik%C3%A4l%C3%A4inen")).body.items as Tx[];
    expect(matti.every((t) => t.category === "education")).toBe(true);

    const r = await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "gifts_donations", createRule: true });
    expect(r.body.changed).toBe(3);
    const rules = (await admin.call("GET", "/api/rules")).body.rules;
    expect(rules.map((x: { field: string; pattern: string }) => `${x.field}:${x.pattern}`).sort()).toEqual(["any:Meikäläinen", "merchant_exact:Matti Meikäläinen"]);
  });

  it("gives the change back: every row of the merchant, the tapped one too, returns to where it was", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const rows = async (): Promise<Tx[]> => (await admin.call("GET", "/api/transactions?limit=50")).body.items;
    const before = await rows();
    const matti = before.filter((t) => t.merchant === "Matti Meikäläinen");
    const state = (list: Tx[]) => list.map((t) => `${t.id}:${t.category}:${t.categorySource}`).sort();

    const r = await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "gifts_donations", createRule: true });
    expect(r.body.undo).toEqual({ category: null, rule: [] });
    const undone = await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, r.body.undo);
    expect(undone).toMatchObject({ status: 200, body: { changed: 3 } });
    expect(state(await rows())).toEqual(state(before));
    expect((await admin.call("GET", "/api/rules")).body.rules).toEqual([]);
  });

  it("gives back a rule the change replaced, and a category the row had by hand", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const rows = async (): Promise<Tx[]> => (await admin.call("GET", "/api/transactions?limit=50")).body.items;
    const matti = (await rows()).filter((t) => t.merchant === "Matti Meikäläinen");
    await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "gifts_donations", createRule: true });
    const mid = await rows();

    const r = await admin.call("PATCH", `/api/transactions/${matti[1]!.id}`, { category: "shopping", createRule: true });
    expect(r.body.undo).toEqual({ category: null, rule: [{ field: "merchant_exact", category: "gifts_donations", priority: 5 }] });
    await admin.call("POST", `/api/transactions/${matti[1]!.id}/undo-category`, r.body.undo);
    expect(await rows()).toEqual(mid);
    expect((await admin.call("GET", "/api/rules")).body.rules).toMatchObject([{ field: "merchant_exact", category: "gifts_donations" }]);

    // a row alone (no rule) that had its own category by hand goes back to that, not to the rules' choice
    const alone = await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "shopping" });
    expect(alone.body.undo).toEqual({ category: "gifts_donations" });
    await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, alone.body.undo);
    expect(await rows()).toEqual(mid);

    expect((await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, { category: null, rule: [{ field: "any", category: "shopping", priority: 5 }] })).status).toBe(400);
    expect((await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, { category: null, rule: "shopping" })).status).toBe(400);
    expect((await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, { category: "nonsense" })).status).toBe(400);
    expect((await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, {})).status).toBe(400);
  });

  it("gives back a rule with its own field and priority, so the rows end under the rule that held them before", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const rows = async (): Promise<Tx[]> => (await admin.call("GET", "/api/transactions?limit=50")).body.items;
    const matti = (await rows()).filter((t) => t.merchant === "Matti Meikäläinen");
    // a broader rule first, then the merchant's own at the same priority: the broader one wins by its id
    await admin.call("POST", "/api/rules", { field: "any", pattern: "Meikäläinen", category: "education" });
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Matti Meikäläinen", category: "pets" });
    const before = await rows();
    const r = await admin.call("PATCH", `/api/transactions/${matti[0]!.id}`, { category: "gambling", createRule: true });
    expect(r.body.undo.rule).toEqual([{ field: "merchant", category: "pets", priority: 10 }]);
    await admin.call("POST", `/api/transactions/${matti[0]!.id}/undo-category`, r.body.undo);
    expect(await rows()).toEqual(before);
    expect((await admin.call("GET", "/api/rules")).body.rules).toMatchObject([{ field: "any" }, { field: "merchant", category: "pets", priority: 10 }]);
  });

  it("gives back a whole-word rule to the longer names it reached too, with no other rule to hold them", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const rows = async (): Promise<Tx[]> => (await admin.call("GET", "/api/transactions?limit=50")).body.items;
    await admin.call("POST", "/api/rules", { field: "merchant", pattern: "Matti Meikäläinen", category: "pets" });
    // the shortcut of a single change runs only on data the current build has derived
    await s.settings.set("app_build", s.build.id);
    const before = await rows();
    const mobilepay = (list: Tx[]) => list.find((t) => t.merchant === "Mobilepay Matti Meikäläinen")!;
    expect(mobilepay(before).category).toBe("pets");

    const tapped = before.find((t) => t.merchant === "Matti Meikäläinen")!;
    const r = await admin.call("PATCH", `/api/transactions/${tapped.id}`, { category: "gambling", createRule: true });
    expect(mobilepay(await rows()).category).not.toBe("pets");
    await admin.call("POST", `/api/transactions/${tapped.id}/undo-category`, r.body.undo);
    expect(await rows()).toEqual(before);
  });

  it("accepts merchant_exact from the rules page", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const r = await admin.call("POST", "/api/rules", { field: "merchant_exact", pattern: "matti meikäläinen", category: "gifts_donations" });
    expect(r).toMatchObject({ status: 200, body: { changed: 3 } });
    expect((await admin.call("POST", "/api/rules", { field: "regex", pattern: "x", category: "gifts_donations" })).status).toBe(400);
  });
});
