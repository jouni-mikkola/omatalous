/** Bought with credit: a loan drawn and the large purchase it paid, and the month figures that name it. */
import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { financedPurchases } from "../src/analysis/financed.ts";
import { cashflowMonthsReport } from "../src/overview.ts";
import type { Account } from "../src/types.ts";
import { tx } from "./helpers.ts";

const own: Account = { id: "own", name: "Käyttötili", type: "checking" } as Account;
const TODAY = "2026-07-05";
const MONTHS = ["01", "02", "03", "04", "05", "06"];
const pay = MONTHS.map((m) => tx({ accountId: "own", bookingDate: `2026-${m}-10`, amountCents: 300_000, merchant: "Esimerkki Oy", category: "salary" }));
const food = MONTHS.map((m) => tx({ accountId: "own", bookingDate: `2026-${m}-12`, amountCents: -40_000, merchant: "Kauppa Esimerkki", category: "groceries" }));
const draw = (bookingDate: string, amountCents: number) => tx({ accountId: "own", bookingDate, amountCents, merchant: "Rahoitus Esimerkki", category: "credit_draw" });
const car = (bookingDate: string, amountCents = -1_300_000) => tx({ accountId: "own", bookingDate, amountCents, merchant: "Autoliike Esimerkki", category: "vehicle_purchase" });
const ctxOf = (rows: ReturnType<typeof tx>[]) => createContext([...pay, ...food, ...rows], [own], TODAY);

describe("a purchase bought with credit", () => {
  it("a loan of 20 000 pays the car of 13 000 bought four days later, and the month and the months' sums name it", () => {
    const bought = car("2026-02-09");
    const ctx = ctxOf([draw("2026-02-05", 2_000_000), bought]);
    expect([...financedPurchases(ctx)]).toEqual([[bought.id, 1_300_000]]);
    const r = cashflowMonthsReport(ctx, { from: "2026-01-01", to: TODAY });
    expect(r.months.map((m) => [m.month, m.borrowedCents, m.financedCents])).toEqual([
      ["2026-01", 0, 0],
      ["2026-02", 2_000_000, 1_300_000],
      ["2026-03", 0, 0],
      ["2026-04", 0, 0],
      ["2026-05", 0, 0],
      ["2026-06", 0, 0],
      ["2026-07", 0, 0],
    ]);
    // the car is still spending of February; the difference without it is what the income left
    expect(r.months[1]).toMatchObject({ spendCents: 1_340_000, netCents: -1_040_000 });
    // the complete months are February to June: the history starts in the middle of January
    expect(r.completeTotals).toMatchObject({ months: 5, borrowedCents: 2_000_000, financedCents: 1_300_000, netCents: 5 * 260_000 - 1_300_000, ownNetCents: 5 * 260_000 });
  });

  it("a smaller loan pays its own sum of the car, and no more", () => {
    const bought = car("2026-02-09");
    expect([...financedPurchases(ctxOf([draw("2026-02-05", 500_000), bought]))]).toEqual([[bought.id, 500_000]]);
  });

  it("no credit pays a car bought before the draw, one bought over 60 days after it, or one a draw under 1 000 € came before", () => {
    expect(financedPurchases(ctxOf([draw("2026-02-05", 2_000_000), car("2026-02-04")])).size).toBe(0);
    expect(financedPurchases(ctxOf([draw("2026-02-05", 2_000_000), car("2026-04-07")])).size).toBe(0);
    expect(financedPurchases(ctxOf([draw("2026-02-05", 2_000_000), car("2026-04-06")])).size).toBe(1);
    expect(financedPurchases(ctxOf([draw("2026-02-05", 99_900), car("2026-02-09")])).size).toBe(0);
    // and the ordinary spending of the month is bought with no credit
    expect(financedPurchases(ctxOf([draw("2026-02-05", 2_000_000)])).size).toBe(0);
  });
});
