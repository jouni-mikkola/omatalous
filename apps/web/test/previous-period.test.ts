import { describe, expect, it } from "vitest";
import { previousPeriod } from "../src/pages/transactions/previous-period.ts";

describe("previousPeriod: the days the strip's chips set the figures against", () => {
  it("sets a month's first days against the same days of the month before", () => {
    expect(previousPeriod({ from: "2026-12-01", to: "2026-12-09" })).toEqual({ from: "2026-11-01", to: "2026-11-09" });
  });

  it("sets a whole month against the whole month before, and keeps a day the month before lacks inside it", () => {
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(previousPeriod({ from: "2026-03-01", to: "2026-03-30" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });

  it("sets any other period against the days of equal length just before it, and the whole history against nothing", () => {
    expect(previousPeriod({ from: "2026-12-05", to: "2026-12-11" })).toEqual({ from: "2026-11-28", to: "2026-12-04" });
    expect(previousPeriod({ from: "", to: "" })).toBeNull();
  });
});
