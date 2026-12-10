import { describe, expect, it } from "vitest";
import { memoOn } from "../src/services/context-memo.ts";
import { seedCsv } from "./csv-seed.ts";
import { setupApp } from "./helpers.ts";

// What Tapahtumat draws above and beside its rows (VT2): the sums of whole days, the strip's histogram, its span and
// difference, the drill's twelve months and an account's digits. Every one is the server's; the web adds up nothing.
const HEADER = "Kirjauspäivä;Määrä;Maksaja;Maksunsaaja;Nimi;Otsikko;Viitenumero;Valuutta";
const CHECKING = "FI12 1234 5600 0785 41";
const SAVINGS = "FI45 1234 5600 0921 77";
const EMPLOYER = "FI96 1234 5600 0007 93";
const csv = [
  HEADER,
  `2026/09/30;1799,69;${EMPLOYER};${CHECKING};RAKENNUS-SAARINEN OY;PALKKA;;EUR`,
  `2026/09/16;-300,00;${CHECKING};${SAVINGS};LAAKSONEN MIKKO JA ANNA;OMA SIIRTO;;EUR`,
  `2026/09/05;-44,15;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/05;-10,00;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/08/20;-21,30;${CHECKING};;;LIDL TIKKURILA;;EUR`,
  `2026/09/03;-106,66;${CHECKING};;;PRISMA TIKKURILA;;EUR`,
].join("\n");

type DaySum = { date: string; inCents: number; outCents: number };

describe("GET /api/transactions: the strip and the day rows", () => {
  it("sums whole days also when the page cuts one, bins the span to the cent and gives its difference", async () => {
    const { s, admin } = await setupApp();
    expect((await seedCsv(s, admin, { content: csv, accountName: "Käyttötili", accountType: "checking" })).status).toBe(200);
    const all = (await admin.call("GET", "/api/transactions?limit=500")).body;
    expect(all.span).toEqual({ from: "2026-08-20", to: "2026-09-30" });
    expect(all.netCents).toBe(all.inCents - all.outCents);
    expect(all.histogram.unit).toBe("day");
    expect(all.histogram.bins).toHaveLength(42);
    const binOut = all.histogram.bins.reduce((n: number, b: DaySum) => n + b.outCents, 0);
    expect(binOut).toBe(all.outCents);

    // the newest three rows: 30.9., 16.9. and one of the two rows of 5.9.; the day's sums still hold both
    const page = (await admin.call("GET", "/api/transactions?limit=3")).body;
    const fifth: DaySum = page.daySums.find((d: DaySum) => d.date === "2026-09-05");
    expect(page.items.filter((t: { bookingDate: string }) => t.bookingDate === "2026-09-05")).toHaveLength(1);
    expect(fifth).toEqual({ date: "2026-09-05", inCents: 0, outCents: 5415, netCents: -5415 });
    // only the days of the rows on the page
    expect(page.daySums.map((d: DaySum) => d.date).sort()).toEqual(["2026-09-05", "2026-09-16", "2026-09-30"]);

    const filtered = (await admin.call("GET", "/api/transactions?from=2026-09-01&to=2026-09-30")).body;
    expect(filtered.span).toEqual({ from: "2026-09-01", to: "2026-09-30" });
    expect(filtered.histogram.bins).toHaveLength(30);

    // the change of each sum from the days before: the server takes the difference, the page only draws it
    const against = (await admin.call("GET", "/api/transactions?from=2026-09-01&to=2026-09-30&againstFrom=2026-08-01&againstTo=2026-08-31&limit=1")).body;
    const august = (await admin.call("GET", "/api/transactions?from=2026-08-01&to=2026-08-31&limit=1")).body;
    expect(against.against).toEqual({ inCents: filtered.inCents - august.inCents, outCents: filtered.outCents - august.outCents, netCents: filtered.netCents - august.netCents, leftCents: filtered.leftCents - august.leftCents });
    expect(filtered.against).toBeNull();

    // a span of over three months has the days that spent as a calendar, one of the days adding up to the strip; a month has none
    const year = (await admin.call("GET", "/api/transactions?from=2026-01-01&to=2026-09-30&limit=1")).body;
    expect(year.calendar.reduce((n: number, d: { cents: number }) => n + d.cents, 0)).toBe(year.outCents);
    expect(year.calendar.find((d: { date: string }) => d.date === "2026-09-03")).toMatchObject({ cents: 10666, level: 3 });
    expect(filtered.calendar).toBeUndefined();

    // the running total of a month ends at its Menot, and the month before is a line only where it has rows
    const running = (await admin.call("GET", "/api/transactions?from=2026-09-01&to=2026-09-30&cumulative=1&limit=1")).body.cumulative;
    expect(running.month).toBe("2026-09");
    expect(running.now).toHaveLength(30);
    expect(running.now[29]).toBe(filtered.outCents);
    expect(running.now[4]).toBe(10666 + 5415);
    expect(running.before).toEqual({ month: "2026-08", cents: expect.any(Array) });
    expect(running.before.cents[30]).toBe(august.outCents);
    expect(running.yearAgo).toBeNull();
    expect((await admin.call("GET", "/api/transactions?from=2026-09-02&to=2026-09-30&cumulative=1&limit=1")).body.cumulative).toBeNull();
  });

  it("a day's net takes what moved onto savings off with what was spent", async () => {
    const { s, admin } = await setupApp();
    await s.agreements.replaceMembers([{ id: "m1", name: "Kaisa Esimerkki", isNew: true }], "2026-09-01");
    const rows = [HEADER, `2026/09/03;-50,00;${CHECKING};${SAVINGS};KAISA ESIMERKKI;SÄÄSTÖ;;EUR`, `2026/09/03;-10,00;${CHECKING};;;LIDL TIKKURILA;;EUR`].join("\n");
    expect((await seedCsv(s, admin, { content: rows, accountName: "Käyttötili", accountType: "checking" })).status).toBe(200);
    const list = (await admin.call("GET", "/api/transactions?limit=50")).body;
    expect(list.savedCents).toBe(5000);
    expect(list.daySums).toEqual([{ date: "2026-09-03", inCents: 0, outCents: 1000, netCents: -6000 }]);
  });

  it("gives a category one colour on the first page, in the list under a filter, among the merchants and in the reports", async () => {
    const { s, admin } = await setupApp();
    expect((await seedCsv(s, admin, { content: csv, accountName: "Käyttötili", accountType: "checking" })).status).toBe(200);
    const top = (await admin.call("GET", "/api/dashboard?from=2026-09-01&to=2026-09-30")).body.top.rows.find((r: { category: string }) => r.category === "groceries");
    expect(top.tint).toBeGreaterThanOrEqual(1);
    // an older month and a category filter leave the colour as it is
    const older = (await admin.call("GET", "/api/transactions?category=groceries&from=2026-08-01&to=2026-08-31")).body;
    expect(older.items[0].tint).toBe(top.tint);
    expect(older.tints.groceries).toBe(top.tint);
    const merchants = (await admin.call("GET", "/api/merchants?category=groceries")).body.items;
    expect(merchants[0].tint).toBe(top.tint);
    const spending = (await admin.call("GET", "/api/reports?from=2026-08-01&to=2026-09-30&reports=spendingMonths")).body.spendingMonths;
    expect(spending.categories.find((c: { category: string }) => c.category === "groceries").tint).toBe(top.tint);
    expect(spending.shares.leading.find((c: { category: string }) => c.category === "groceries").tint).toBe(top.tint);
  });

  it("builds the context's row map once and leaves it to the review queue", async () => {
    const { s, admin, adminId } = await setupApp();
    expect((await seedCsv(s, admin, { content: csv, accountName: "Käyttötili", accountType: "checking" })).status).toBe(200);
    const { ctx } = await s.analysis.get(s, adminId, "own");
    const noMap = () => {
      throw new Error("no row map is kept");
    };
    // nothing has asked for the map yet, and the list's request leaves it behind
    expect(() => memoOn(ctx, "review:rows-by-id", null, noMap)).toThrow("no row map is kept");
    expect((await admin.call("GET", "/api/transactions?limit=5")).status).toBe(200);
    const kept = memoOn(ctx, "review:rows-by-id", null, noMap) as Map<string, unknown>;
    expect(kept.size).toBe(ctx.txs.length);
    expect((await admin.call("GET", "/api/transactions?limit=5&offset=5")).status).toBe(200);
    expect(memoOn(ctx, "review:rows-by-id", null, () => new Map())).toBe(kept);
  });

  it("gives the payee's twelve months to the row drill and each account its last digits", async () => {
    const { s, admin } = await setupApp();
    const seeded = await seedCsv(s, admin, { content: csv, accountName: "Käyttötili", accountType: "checking" });
    const id = seeded.body.accountId as string;
    const meta = (await admin.call("GET", "/api/meta")).body;
    expect(meta.accounts.find((a: { id: string }) => a.id === id).digits).toBe("8541");

    const merchant = (await admin.call("GET", "/api/transactions?q=LIDL")).body.items[0].merchant as string;
    const { summary } = (await admin.call("GET", `/api/merchants/summary?merchant=${encodeURIComponent(merchant)}`)).body;
    expect(summary.months).toHaveLength(12);
    expect(summary.months.at(-1)).toEqual({ month: "2026-09", count: 2, outCents: 5415, meanCents: 2708 });
    expect(summary.months.at(-2)).toEqual({ month: "2026-08", count: 1, outCents: 2130, meanCents: 2130 });
    expect(summary.year).toEqual({ count: 3, outCents: 7545, meanCents: 2515 });
  });
});
