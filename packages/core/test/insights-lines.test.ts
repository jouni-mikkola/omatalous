import { describe, expect, it } from "vitest";
import { discountSummary, fuelFills, type Line, records, smallFigures, type Visit } from "../src/insights/index.ts";

const line = (kind: Line["kind"], over: Partial<Line> = {}): Line => ({ visit: "r1", day: "2026-02-01", store: "A 1", name: "X", cents: 100, qtyMilli: 1000, unit: "kpl", kind, ...over });

describe("discountSummary", () => {
  it("adds up the discounts of the year as positive cents by month and store", () => {
    const r = discountSummary([
      line("discount", { cents: -300 }),
      line("discount", { cents: -200, day: "2026-03-05", store: "B 2" }),
      line("discount", { cents: -50, store: "B 2" }),
      line("discount", { cents: -900, day: "2025-03-05" }),
      line("item"),
    ], 2026)!;
    expect(r.cents).toBe(550);
    expect(r.months[1]).toBe(350);
    expect(r.months[2]).toBe(200);
    expect(r.byStore).toEqual([{ store: "A 1", cents: 300 }, { store: "B 2", cents: 250 }]);
  });
  it("is null without a discount", () => expect(discountSummary([line("item")], 2026)).toBeNull());
});

describe("fuelFills", () => {
  it("gives each fill its price per litre, in time order, and charging apart", () => {
    const r = fuelFills([
      line("fuel", { day: "2026-05-02", cents: 7996, qtyMilli: 40_000, unit: "l" }),
      line("fuel", { day: "2026-03-22", cents: 8236, qtyMilli: 41_200, unit: "l" }),
      line("charge", { cents: 900, qtyMilli: 30_500, unit: "kwh" }),
      line("fuel", { day: "2025-03-22", cents: 100, qtyMilli: 1000, unit: "l" }),
    ], 2026)!;
    expect(r.fills.map((f) => [f.day, f.milliEurosPerLitre])).toEqual([["2026-03-22", 1999], ["2026-05-02", 1999]]);
    expect(r.millilitres).toBe(81_200);
    expect(r.cents).toBe(16_232);
    expect(r.charging).toEqual({ count: 1, milliKwh: 30_500, cents: 900 });
  });
  it("is null without fuel or charging", () => expect(fuelFills([line("item")], 2026)).toBeNull());
});

describe("smallFigures", () => {
  it("counts deposits, returns, bags and the pickup table of the year", () => {
    const r = smallFigures([
      line("deposit", { qtyMilli: 3000, cents: 120 }),
      line("deposit", { qtyMilli: null, unit: null, cents: 20 }),
      line("deposit_return", { cents: -240 }),
      line("deposit_return", { cents: -60, visit: "r2" }),
      line("deposit_return", { cents: -10 }),
      line("bag", { qtyMilli: 2000, cents: 52 }),
      line("item", { name: "NOUTOPÖYTÄ VIIKONLOPPU", cents: 1990 }),
      line("item", { name: "Maito" }),
      line("deposit", { day: "2025-02-01" }),
    ], 2026)!;
    expect(r).toEqual({ deposits: { pieces: 4, cents: 140 }, returns: { cents: 310, visits: 2 }, bags: { pieces: 2, cents: 52 }, pickupTables: 1 });
  });
  it("is null for a year without lines", () => expect(smallFigures([], 2026)).toBeNull());
});

const visit = (day: string, time: string, cents: number, items = 1): Visit => ({ day, time, store: "A 1", chain: "A", cents, items });

describe("records", () => {
  it("names the biggest visit, busiest day, runs, times of day and biggest discount", () => {
    const r = records([
      visit("2026-01-02", "11:35", 1000),
      visit("2026-01-03", "08:05", 5000, 12),
      visit("2026-01-03", "23:51", 700),
      visit("2026-01-04", "10:00", 700),
      visit("2026-01-10", "10:00", 300),
      visit("2025-12-31", "23:59", 99_999),
    ], [line("discount", { cents: -250 }), line("discount", { cents: -1500, day: "2026-01-03" })], 2026)!;
    expect(r.biggestVisit).toEqual({ day: "2026-01-03", time: "08:05", store: "A 1", cents: 5000, items: 12 });
    expect(r.busiestDay).toEqual({ day: "2026-01-03", count: 2 });
    expect(r.longestStreak).toEqual({ days: 3, from: "2026-01-02", to: "2026-01-04" });
    expect(r.longestGap).toEqual({ days: 5, from: "2026-01-05", to: "2026-01-09" });
    expect(r.latest.time).toBe("23:51");
    expect(r.earliest.time).toBe("08:05");
    expect(r.first).toEqual({ day: "2026-01-02", time: "11:35", store: "A 1" });
    expect(r.biggestDiscount).toEqual({ day: "2026-01-03", store: "A 1", cents: 1500 });
  });
  it("has no gap when every day was visited and is null for an empty year", () => {
    const r = records([visit("2026-01-02", "10:00", 1)], [], 2026)!;
    expect(r.longestGap).toBeNull();
    expect(r.biggestDiscount).toBeNull();
    expect(records([], [], 2026)).toBeNull();
  });
});
