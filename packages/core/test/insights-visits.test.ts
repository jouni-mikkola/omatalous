import { describe, expect, it } from "vitest";
import { type Line, topProducts, type Visit, visitChains, visitDays, visitHeat, visitMonths } from "../src/insights/index.ts";

const visit = (day: string, time: string, chain: string, cents = 1000): Visit => ({ day, time, store: `${chain} 1`, chain, cents, items: 3 });
// 2026-01-05 is a Monday.
const visits: Visit[] = [
  visit("2026-01-05", "20:10", "A", 1500),
  visit("2026-01-12", "20:40", "A", 2500),
  visit("2026-01-13", "09:00", "B"),
  visit("2026-01-14", "09:30", "B"),
  visit("2026-03-02", "12:00", "C", 500),
  visit("2025-11-20", "12:00", "A"),
  visit("2025-12-01", "12:00", "A"),
];

describe("visitChains", () => {
  it("counts the visits of the year by chain and keeps one dot per visit in time order", () => {
    const r = visitChains(visits, 2026)!;
    expect(r.total).toBe(5);
    expect(r.byChain).toEqual([{ chain: "A", count: 2 }, { chain: "B", count: 2 }, { chain: "C", count: 1 }]);
    expect(r.dots.map((d) => d.day)).toEqual(["2026-01-05", "2026-01-12", "2026-01-13", "2026-01-14", "2026-03-02"]);
  });
  it("is null for a year with no visit", () => {
    expect(visitChains(visits, 2024)).toBeNull();
    expect(visitChains([], 2026)).toBeNull();
  });
});

describe("visitHeat", () => {
  it("fills weekday by hour from Monday and names the top cell", () => {
    const r = visitHeat(visits, 2026)!;
    expect(r.grid[0]![20]).toBe(2);
    expect(r.grid[1]![9]).toBe(1);
    expect(r.top).toEqual({ weekday: 0, hour: 20, count: 2 });
  });
  it("is null for an empty year", () => expect(visitHeat([], 2026)).toBeNull());
});

describe("visitMonths", () => {
  it("counts and adds up per month and gives last year only for covered months", () => {
    const r = visitMonths(visits, 2026, "2025-10-01")!;
    expect(r.months[0]).toEqual({ count: 4, cents: 6000 });
    expect(r.months[2]).toEqual({ count: 1, cents: 500 });
    expect(r.months[1]).toEqual({ count: 0, cents: 0 });
    expect(r.topMonth).toBe(0);
    expect(r.previous[10]).toBe(1);
    expect(r.previous[11]).toBe(1);
    expect(r.previous[8]).toBeNull();
    expect(visitMonths(visits, 2026)!.previous.every((p) => p === null)).toBe(true);
  });
  it("is null for an empty year", () => expect(visitMonths([], 2026)).toBeNull());
});

describe("visitDays", () => {
  it("counts the days, the range and the longest run of days in a row", () => {
    const r = visitDays(visits, 2026)!;
    expect(r.count).toBe(5);
    expect(r.rangeDays).toBe(61); // 1.1. to 2.3.
    expect(r.longestStreak).toEqual({ days: 3, from: "2026-01-12", to: "2026-01-14" });
    expect(visitDays(visits, 2026, "2026-12-31")!.rangeDays).toBe(365);
  });
  it("is null for an empty year", () => expect(visitDays([], 2026)).toBeNull());
});

const line = (name: string, over: Partial<Line> = {}): Line => ({ receipt: "r1", day: "2026-02-01", store: "A 1", name, cents: 100, qtyMilli: 1000, unit: "kpl", kind: "item", ...over });

describe("topProducts", () => {
  it("counts pieces by name without case, leaves out other kinds and other years", () => {
    const lines = [
      line("Maito", { qtyMilli: 2000, cents: 200 }),
      line("MAITO", { receipt: "r2" }),
      line("Leipä", { receipt: "r2", cents: 300 }),
      line("Juusto", { unit: "kg", qtyMilli: 450, cents: 400 }),
      line("Muovikassi", { kind: "bag" }),
      line("Maito", { day: "2025-02-01" }),
    ];
    const r = topProducts(lines, 2026, 2)!;
    expect(r.top).toEqual([{ name: "Maito", count: 3, cents: 300 }, { name: "Juusto", count: 1, cents: 400 }]);
    expect(r.pieces).toBe(5);
    expect(r.distinct).toBe(3);
  });
  it("is null when the year has no product", () => expect(topProducts([], 2026, 5)).toBeNull());
});
