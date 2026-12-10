import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildReports } from "../src/reports/index.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const eat = (bookingDate: string, merchant: string, amountCents: number, more: Partial<Transaction> = {}) => tx({ bookingDate, merchant, amountCents, category: "restaurants", ...more });

describe("eating out", () => {
  it("a kind per row, the kinds add up to each month and the places to the total", () => {
    const rows = [
      eat("2026-08-05", "Wolt", -2500, { category: "food_delivery" }),
      eat("2026-08-06", "Kotipizza", -1800),
      // a name that says lunch, whatever the sum; a lunch cafe is lunch
      eat("2026-08-07", "Lounaskahvila Aalto", -4000),
      eat("2026-08-08", "Leipomo Aalto", -900),
      eat("2026-08-10", "Aalto Taproom", -1500),
      // one place, two kinds: a weekday meal of at most two lunches, and a Saturday
      eat("2026-09-02", "Kiinalainen Oy", -2900),
      eat("2026-09-05", "Kiinalainen Oy", -2900),
      // booked on a Monday, bought on the Saturday the reference names
      eat("2026-09-14", "Kiinalainen Oy", -2000, { reference: "260912000123" }),
      eat("2026-09-15", "Kiinalainen Oy", -3300),
      tx({ bookingDate: "2026-09-16", merchant: "K-Market", amountCents: -2000, category: "groceries" }),
    ];
    const e = buildReports({ ctx: createContext(rows, [checking], "2026-10-09"), range: { from: "2026-01-01", to: "2026-09-30" }, balances: [] }, ["eatingOut"]).eatingOut;
    expect(e.kinds.map((k) => [k.kind, k.totalCents, k.visits])).toEqual([
      ["lunch", 6900, 2],
      ["restaurant", 8200, 3],
      ["cafe", 900, 1],
      ["fast_food", 1800, 1],
      ["delivery", 2500, 1],
      ["bar", 1500, 1],
    ]);
    e.months.forEach((_, i) => expect(e.kinds.reduce((sum, k) => sum + (k.values[i] ?? 0), 0)).toBe(e.totals[i] ?? 0));
    expect(e.totalCents).toBe(21800);
    expect(e.places.reduce((sum, p) => sum + p.cents, 0)).toBe(e.totalCents);
    expect([e.visits, e.placeCount, e.places.length]).toEqual([9, 6, 7]);
    expect(e.places[0]).toEqual({ name: "Kiinalainen Oy", kind: "restaurant", visits: 3, cents: 8200, perVisitCents: 2733, lastDate: "2026-09-15" });
  });
});
