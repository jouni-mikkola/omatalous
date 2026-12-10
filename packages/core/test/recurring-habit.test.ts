import { describe, expect, it } from "vitest";
import { addDays, DAYS_PER_MONTH } from "../src/dates.ts";
import { detectRecurring } from "../src/recurring.ts";
import { tx } from "./helpers.ts";

const today = "2026-11-20";
const purchase = (bookingDate: string, euros: number, merchant: string, category = "subscriptions") => tx({ bookingDate, amountCents: -euros * 100, merchant, category });

describe("series that are no single monthly number", () => {
  it("a run of top-ups in one month is no habit of every month", () => {
    const txs = [
      purchase("2026-09-24", 20, "Topup"),
      ...["2026-10-09", "2026-10-10", "2026-10-11", "2026-10-13", "2026-10-13", "2026-10-13"].map((d) => purchase(d, 100, "Topup")),
      purchase("2026-11-13", 20, "Topup"),
    ];
    expect(detectRecurring(txs, today).filter((s) => s.merchant === "Topup")).toEqual([]);
  });

  it("a habit's refunds come off its monthly figure", () => {
    const gaps = [0, 3, 5, 6, 9, 14, 17, 22, 28, 31, 37, 41, 46, 52, 55, 61, 66, 70, 74, 80, 85];
    const buys = gaps.map((g, i) => purchase(addDays("2026-08-26", g), 18 + (i % 5) * 4, "Shop", "groceries"));
    const refund = tx({ bookingDate: "2026-10-20", amountCents: 6000, merchant: "Shop", category: "groceries" });
    const [plain] = detectRecurring(buys, today);
    const [netted] = detectRecurring([...buys, refund], today);
    expect(plain).toMatchObject({ kind: "habit" });
    expect(plain!.monthlyCents - netted!.monthlyCents).toBe(Math.round(6000 / (90 / DAYS_PER_MONTH)));
  });

  it("a varying amount after a long silence is no bill", () => {
    const run = [["2025-12-15", 53], ["2026-01-15", 53], ["2026-02-13", 204], ["2026-03-13", 216]] as const;
    const early = run.map(([d, euros]) => purchase(d, euros, "Gadgets", "other"));
    expect(detectRecurring([...early, purchase("2026-11-20", 460, "Gadgets", "other")], today)).toEqual([]);
    // the same run with the next charge a month on is a bill
    expect(detectRecurring([...early, purchase("2026-04-10", 460, "Gadgets", "other")], "2026-04-12")).toMatchObject([{ kind: "bill" }]);
  });
});
