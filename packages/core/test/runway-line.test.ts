import { describe, expect, it } from "vitest";
import { runwayLine } from "../src/runway-line.ts";

const base = { today: "2026-11-11", balanceCents: 500_000, leftCents: 200_000, paydayDate: "2026-11-25", span: 30 };

describe("the balance line of the next 30 days", () => {
  it("slopes to the sum left on the payday, jumps by the pay and drops by each bill of its day on", () => {
    const rows = [
      { date: "2026-11-15", name: "Vuokra", cents: -100_000 },
      { date: "2026-11-25", name: "Palkka", cents: 300_000 },
      { date: "2026-11-25", name: "Sähkö", cents: -10_000 },
      { date: "2026-12-05", name: "Netti", cents: -5_000 },
    ];
    const line = runwayLine({ ...base, rows });
    expect(line.points[0]).toEqual({ day: 0, cents: 500_000 });
    expect(line.points[1]).toEqual({ day: 14, cents: 200_000 });
    expect(line.steps.map((s) => [s.day, s.inCents, s.outCents, s.afterPayCents, s.afterCents])).toEqual([
      [14, 300_000, -10_000, 500_000, 490_000],
      [24, 0, -5_000, 490_000, 485_000],
    ]);
    // the bill before the payday is on the slope, already in the sum the payday meets
    expect(line.before.map((b) => b.name)).toEqual(["Vuokra"]);
    expect(line.points.at(-1)).toEqual({ day: 30, cents: 485_000 });
    expect(line.span).toBe(30);
    expect(line.low).toBe(0);
    expect(line.high).toBe(500_000);
  });

  it("is flat from the payday when no payment is known, and starts at the sum left when the payday is today", () => {
    const line = runwayLine({ ...base, paydayDate: "2026-11-11", rows: [] });
    expect(line.points).toEqual([{ day: 0, cents: 200_000 }, { day: 30, cents: 200_000 }]);
    expect(line.estimateEnd).toBe(0);
  });
});
