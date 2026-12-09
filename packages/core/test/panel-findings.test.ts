import { describe, expect, it } from "vitest";
import "../src/messages-en.ts";
import "../src/messages-late.ts";
import {
  billsMonthFinding,
  categoryFinding,
  cheapestMonthFinding,
  comingFinding,
  findingAccent,
  findingText,
  paceFinding,
  priciestMonthFinding,
  shortMonthsFinding,
  spendGroupFinding,
  topThreeFinding,
  usualMonthFinding,
} from "../src/panel-findings.ts";

const month = (m: string, spendCents: number | null, complete = true, largeCents = 0) => ({ month: m, spendCents, largeCents, complete });
const year = [month("2026-01", 200_000), month("2026-02", 500_000, true, 300_000), month("2026-03", 150_000), month("2026-04", 220_000), month("2026-05", 210_000), month("2026-06", 230_000), month("2026-07", 90_000, false)];

describe("panel findings", () => {
  it("picks the dearest and the cheapest of the complete months only, and names the large purchases", () => {
    const priciest = priciestMonthFinding(year)!;
    expect(priciest.key).toBe("finding.month_priciest_large");
    expect(findingText(priciest, "fi")).toMatch(/^Helmikuu oli kallein kuukausi: 3\s?000\s€ meni isoihin hankintoihin$/u);
    expect(findingAccent(priciest, "fi")).toMatch(/^3\s?000\s€$/u);
    // July is cheaper but not complete
    expect(findingText(cheapestMonthFinding(year)!, "en")).toMatch(/^March was the cheapest month: spending €1,500$/u);
    expect(priciestMonthFinding(year.slice(0, 4))).toBeNull();
  });

  it("tells the usual month as a deficit or a surplus, and nothing under two months", () => {
    expect(usualMonthFinding({ months: 6, averageRegularNetCents: -12_000 })!.key).toBe("finding.usual_deficit");
    expect(usualMonthFinding({ months: 6, averageRegularNetCents: 5000 })!.key).toBe("finding.usual_surplus");
    expect(usualMonthFinding({ months: 1, averageRegularNetCents: -12_000 })).toBeNull();
  });

  it("tells the pace both ways and stays quiet for a small difference or months that do not compare", () => {
    const pace = (currentTotal: number, toToday: number | null) => ({ month: "2026-12", currentTotal, previous: toToday === null ? null : { toToday } });
    expect(paceFinding(pace(300_000, 100_000))!.key).toBe("finding.pace_more");
    expect(paceFinding(pace(100_000, 300_000))!.key).toBe("finding.pace_less");
    expect(paceFinding(pace(100_500, 100_000))).toBeNull();
    expect(paceFinding(pace(100_000, null))).toBeNull();
  });

  it("names one purchase that took much of the month, else the category that took the most", () => {
    expect(categoryFinding([{ label: "Auto", cents: 56_000, count: 1 }, { label: "Ruoka", cents: 34_000, count: 20 }, { label: "Muu", cents: 10_000, count: 5 }])!.key).toBe("finding.category_one_buy");
    expect(categoryFinding([{ label: "Ruoka", cents: 30_000, count: 20 }, { label: "Auto", cents: 70_000 - 40_000, count: 3 }, { label: "Muu", cents: 40_000, count: 9 }])!.key).toBe("finding.category_top");
    expect(categoryFinding([{ label: "A", cents: 10, count: 2 }, { label: "B", cents: 10, count: 2 }, { label: "C", cents: 10, count: 2 }, { label: "D", cents: 10, count: 2 }, { label: "E", cents: 10, count: 2 }])).toBeNull();
  });

  it("gives the range the coming months leave and nothing without a sum", () => {
    expect(findingText(comingFinding([{ afterCents: 40_000 }, { afterCents: -10_000 }, { afterCents: null }])!, "fi")).toMatch(/jää -?[−-]?100\s€–400\s€$/u);
    expect(comingFinding([{ afterCents: null }])).toBeNull();
  });

  it("tells debt service when it is the larger half of the spending, else the largest group", () => {
    const group = (name: string, totalCents: number, share: number, kind: string) => ({ group: name, totalCents, share, categories: [{ kind, totalCents }] });
    expect(spendGroupFinding({ totalCents: 100, groups: [group("Velanhoito", 60, 0.6, "debt"), group("Ruoka", 30, 0.3, "expense"), group("Muu", 10, 0.1, "expense")] })!.key).toBe("finding.spend_debt");
    expect(spendGroupFinding({ totalCents: 100, groups: [group("Ruoka", 40, 0.4, "expense"), group("Asuminen", 35, 0.35, "expense"), group("Muu", 25, 0.25, "expense")] })!.key).toBe("finding.spend_group");
    expect(spendGroupFinding({ totalCents: 0, groups: [] })).toBeNull();
    expect(topThreeFinding({ totalCents: 100, groups: [{ categories: [{ totalCents: 40 }, { totalCents: 30 }, { totalCents: 20 }] }, { categories: [{ totalCents: 10 }] }] })!.values.shareShare).toBeCloseTo(0.9);
    expect(topThreeFinding({ totalCents: 100, groups: [{ categories: [{ totalCents: 100 }] }] })).toBeNull();
  });

  it("tells how much of this month's bills is paid, and the months the bills exceed the pays", () => {
    expect(billsMonthFinding({ billsCents: 50_000, paidCents: 0 })!.key).toBe("finding.bills_none_paid");
    expect(billsMonthFinding({ billsCents: 50_000, paidCents: 10_000 })!.key).toBe("finding.bills_some_paid");
    expect(billsMonthFinding({ billsCents: 0, paidCents: 10_000 })!.key).toBe("finding.bills_all_paid");
    expect(billsMonthFinding({ billsCents: 0, paidCents: 0 })).toBeNull();
    const short = shortMonthsFinding([{ afterCents: -30_000 }, { afterCents: 10_000 }, { afterCents: -60_000 }, { afterCents: null }])!;
    expect(short.values).toEqual({ count: 2, sumCents: 90_000 });
    expect(shortMonthsFinding([{ afterCents: 10_000 }])).toBeNull();
  });
});
