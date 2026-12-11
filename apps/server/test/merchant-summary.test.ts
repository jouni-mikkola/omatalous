import { describe, expect, it } from "vitest";
import { optimizeDatabase } from "../src/db/pragmas.ts";
import { seedCsv } from "./csv-seed.ts";
import { setupApp } from "./helpers.ts";

const HEADER = "Kirjauspäivä;Määrä;Maksaja;Maksunsaaja;Nimi;Otsikko;Viitenumero;Valuutta";
const CHECKING = "FI12 1234 5600 0785 41";
const SAVINGS = "FI45 1234 5600 0921 77";
const monthly = Array.from({ length: 6 }, (_, i) => `2026/0${4 + i}/05;-9,99;${CHECKING};;;SPOTIFY;;EUR`);
const content = [
  HEADER,
  `2026/09/20;-12,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`,
  `2026/09/02;-30,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`,
  `2026/09/06;35,00;;${CHECKING};;XYZZY TUNTEMATON;;EUR`,
  `2025/12/24;-10,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`,
  ...monthly,
].join("\n");

const summary = async (c: { call: (m: string, p: string) => Promise<{ status: number; body: any }> }, merchant: string, extra = "") =>
  c.call("GET", `/api/merchants/summary?merchant=${encodeURIComponent(merchant)}${extra}`);

describe("GET /api/merchants/summary", () => {
  it("adds up the whole history of one merchant", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const r = await summary(admin, "Xyzzy Tuntematon");
    expect(r.status).toBe(200);
    expect(r.body.summary).toMatchObject({
      merchant: "Xyzzy Tuntematon",
      count: 4,
      firstDate: "2025-12-24",
      lastDate: "2026-09-20",
      transfers: 0,
      category: "restaurants",
      // the history starts on 24.12., so January to September are the complete months; 42 € in one of them is no monthly cost
      monthly: { monthlyCents: null, yearCents: 4200, months: 9, fromSeries: false },
      recurring: null,
    });
  });

  it("shows the figure per month Kauppiaat shows: a series' own, else the complete months", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const series = ((await admin.call("GET", "/api/recurring")).body.series as { merchant: string; active: boolean; monthlyCents: number; yearlyCents: number }[]).find((r) => r.merchant === "Spotify" && r.active)!;
    const spotify = (await summary(admin, "Spotify")).body.summary;
    expect(spotify.monthly).toEqual({ monthlyCents: series.monthlyCents, yearCents: series.yearlyCents, months: 0, fromSeries: true });
    const listed = (await admin.call("GET", "/api/merchants")).body.items as { merchant: string; monthlyCents: number }[];
    expect(listed.find((m) => m.merchant === "Spotify")!.monthlyCents).toBe(series.monthlyCents);
    expect(listed.find((m) => m.merchant === "Xyzzy Tuntematon")!.monthlyCents).toBe((await summary(admin, "Xyzzy Tuntematon")).body.summary.monthly.monthlyCents);
  });

  it("gives a figure per month for a merchant paid in at least two thirds of the complete months, and none for fewer", async () => {
    const { admin, s } = await setupApp();
    const rows = [`2025/12/24;-10,00;${CHECKING};;;XYZZY TUNTEMATON;;EUR`, `2026/01/09;-5,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/02/14;-20,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/04/03;-35,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/05/12;-5,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/06/09;-5,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/08/22;-10,00;${CHECKING};;;KIOSKI ESIMERKKI;;EUR`, `2026/02/20;-40,00;${CHECKING};;;KAUPPA SATUNNAINEN;;EUR`, `2026/03/03;-40,00;${CHECKING};;;KAUPPA SATUNNAINEN;;EUR`, `2026/08/18;-40,00;${CHECKING};;;KAUPPA SATUNNAINEN;;EUR`];
    await seedCsv(s, admin, { content: [HEADER, ...rows].join("\n"), accountName: "Käyttötili" });
    // 80 € in six of the nine complete months; 120 € in three of them is a payee bought from now and then
    const kiosk = (await summary(admin, "Kioski Esimerkki")).body.summary;
    expect(kiosk.monthly).toEqual({ monthlyCents: 889, yearCents: 8000, months: 9, fromSeries: false });
    expect((await summary(admin, "Kauppa Satunnainen")).body.summary.monthly).toMatchObject({ monthlyCents: null, yearCents: 12000 });
    const listed = (await admin.call("GET", "/api/merchants")).body.items as { merchant: string; monthlyCents: number | null }[];
    expect(listed.find((m) => m.merchant === "Kioski Esimerkki")!.monthlyCents).toBe(889);
  });

  it("counts own transfers as rows but not in the sums or the category", async () => {
    const { admin, s: services } = await setupApp();
    const moved = [`2026/09/16;-300,00;${CHECKING};${SAVINGS};VIRTANEN AINO;OMA SIIRTO;;EUR`, `2026/09/22;-50,00;${CHECKING};;VIRTANEN AINO;LAINA;;EUR`];
    await seedCsv(services, admin, { content: [HEADER, ...moved].join("\n"), accountName: "Käyttötili" });
    await seedCsv(services, admin, { content: [HEADER, `2026/09/16;300,00;${CHECKING};${SAVINGS};VIRTANEN AINO;OMA SIIRTO;;EUR`].join("\n"), accountName: "Säästötili" });
    const rows = (await admin.call("GET", "/api/transactions?limit=50")).body.items as { merchant: string; isTransfer: boolean; amountCents: number; category: string }[];
    const transfers = rows.filter((t) => t.isTransfer);
    expect(transfers).toHaveLength(2);
    const merchant = transfers[0]!.merchant;
    // the payment to the same person is no transfer
    expect(rows.filter((t) => t.merchant === merchant && !t.isTransfer).map((t) => t.amountCents)).toEqual([-5000]);
    const s = (await summary(admin, merchant)).body.summary;
    expect(s).toMatchObject({ count: 3, transfers: 2, outCents: 5000, inCents: 0 });
    expect(s.category).toBe(rows.find((t) => t.merchant === merchant && !t.isTransfer)!.category);
    expect(s.category).not.toBe(transfers[0]!.category);
  });

  it("pays and receives what the strip of the list does: a refund lowers what was paid", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    const card = (await summary(admin, "Xyzzy Tuntematon")).body.summary;
    const strip = (await admin.call("GET", `/api/transactions?merchant=${encodeURIComponent("Xyzzy Tuntematon")}&limit=1`)).body;
    expect([card.inCents, card.outCents]).toEqual([strip.inCents, strip.outCents]);
  });

  it("adds a refund to no Tulot: 60 € paid and 15 € back is 45 € out and none in, on the card and in the strip", async () => {
    const { admin, s } = await setupApp();
    const shop = [HEADER, `2026/09/02;-60,00;${CHECKING};;;KAUPPA ESIMERKKI;;EUR`, `2026/09/06;15,00;;${CHECKING};;KAUPPA ESIMERKKI;;EUR`].join("\n");
    await seedCsv(s, admin, { content: shop, accountName: "Käyttötili" });
    const merchant = (await admin.call("GET", "/api/transactions?limit=5")).body.items[0].merchant as string;
    const card = (await summary(admin, merchant)).body.summary;
    const strip = (await admin.call("GET", `/api/transactions?merchant=${encodeURIComponent(merchant)}&limit=1`)).body;
    expect([card.outCents, card.inCents]).toEqual([4500, 0]);
    expect([strip.outCents, strip.inCents]).toEqual([4500, 0]);
  });

  it("keeps the payment of a card bill out of the months, as the list of merchants does", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content: [HEADER, `2026/09/18;-120,00;${CHECKING};;;KORTTILASKU;;EUR`, `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`].join("\n"), accountName: "Käyttötili" });
    const rows = (await admin.call("GET", "/api/transactions?limit=50")).body.items as { category: string; merchant: string }[];
    const bill = rows.find((t) => t.category === "card_bill")!;
    const billed = (await summary(admin, bill.merchant)).body.summary;
    expect(billed.count).toBe(1);
    expect(billed.year.outCents).toBe(0);
    expect(billed.months.reduce((n: number, m: { outCents: number; count: number }) => n + m.outCents + m.count, 0)).toBe(0);
  });

  it("names the cadence and the next date of a recurring payment", async () => {
    const { admin, s: services } = await setupApp();
    await seedCsv(services, admin, { content, accountName: "Käyttötili" });
    const s = (await summary(admin, "Spotify")).body.summary;
    expect(s.count).toBe(6);
    expect(s.outCents).toBe(5994);
    expect(s.recurring).toMatchObject({ cadence: "monthly", active: true, nextDate: "2026-10-05" });
  });

  it("is empty for an unknown merchant and never reads another user's rows", async () => {
    const { admin, s, member } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    expect((await summary(admin, "Ei Tällaista")).body).toEqual({ summary: null });
    const eero = await member("eero");
    expect((await summary(eero, "Spotify")).body).toEqual({ summary: null });
    const accountId = (await admin.call("GET", "/api/meta")).body.accounts[0].id;
    await admin.call("PUT", `/api/accounts/${accountId}/shares/${eero.id}`);
    expect((await summary(eero, "Spotify")).body).toEqual({ summary: null });
    expect((await summary(eero, "Spotify", "&scope=household")).body.summary.count).toBe(6);
  });

  it("takes the name as data and rejects what is not a name", async () => {
    const { admin, s } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    for (const name of ["'; DROP TABLE transactions; --", "../../etc/passwd", "%", "Spotify' OR '1'='1"]) {
      const r = await summary(admin, name);
      expect(r.status, name).toBe(200);
      expect(r.body, name).toEqual({ summary: null });
    }
    expect((await admin.call("GET", "/api/merchants/summary")).status).toBe(400);
    expect((await admin.call("GET", "/api/merchants/summary?merchant=")).status).toBe(400);
    expect((await summary(admin, "x".repeat(201))).status).toBe(400);
    expect((await s.db.first<{ n: number }>("SELECT COUNT(*) AS n FROM transactions"))?.n).toBeGreaterThan(0);
  });

  it("reads one merchant's rows through the merchant index", async () => {
    const { s, admin } = await setupApp();
    await seedCsv(s, admin, { content, accountName: "Käyttötili" });
    await optimizeDatabase(s.db);
    const plan = (
      await s.db.all<{ detail: string }>(
        "EXPLAIN QUERY PLAN SELECT category, substr(booking_date, 1, 7) AS m, is_transfer != 0 AS moved, COUNT(*) FROM transactions INDEXED BY idx_tx_user_merchant_date WHERE user_id = ? AND merchant = ? GROUP BY category, m, moved",
        ["u", "Spotify"],
      )
    )
      .map((r) => r.detail)
      .join("\n");
    expect(plan).toContain("idx_tx_user_merchant_date");
    expect(plan).not.toMatch(/SCAN transactions(?! USING)/);
  });

  it("needs a signed-in user", async () => {
    const { client } = await setupApp();
    expect((await client().call("GET", "/api/merchants/summary?merchant=Spotify")).status).toBe(401);
  });
});
