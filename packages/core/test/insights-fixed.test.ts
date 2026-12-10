import { describe, expect, it } from "vitest";
import { createContext } from "../src/analysis/context.ts";
import { buildReports } from "../src/reports/index.ts";
import { type Account, NO_INPUTS } from "../src/types.ts";
import { monthlyOn } from "./report-dataset.ts";
import { tx } from "./helpers.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const range = { from: "2026-05-01", to: "2026-10-09" };

const rows = [
  // paid every month to now, the price up at August
  ...monthlyOn("2026-05", 5, 6, (i) => (i < 3 ? -2999 : -3299), { category: "subscriptions", merchant: "Elisa" }),
  // a run of six months that stopped in July
  ...monthlyOn("2026-02", 3, 6, () => -2000, { category: "subscriptions", merchant: "Old Gym" }),
  // marked as stopped on 1 Aug and charged since
  ...monthlyOn("2026-04", 20, 6, () => -1199, { category: "subscriptions", merchant: "Spotify" }),
  // a trial and a plan change in four months in a row: not a payment that comes every month
  ...monthlyOn("2026-06", 17, 4, (i) => [-60, -599, -3599, -3599][i]!, { category: "subscriptions", merchant: "Uber One" }),
  // a payee that is no monthly run (twice in a month), and the bonus: money in, one of it before the range
  tx({ bookingDate: "2026-09-02", amountCents: -500, category: "groceries", merchant: "K-Market" }),
  tx({ bookingDate: "2026-09-20", amountCents: -500, category: "groceries", merchant: "K-Market" }),
  tx({ bookingDate: "2026-06-05", amountCents: 5000, category: "bonus", merchant: "S-Bonus" }),
  tx({ bookingDate: "2026-06-20", amountCents: 3000, category: "bonus", merchant: "S-Bonus" }),
  tx({ bookingDate: "2026-08-10", amountCents: 1000, category: "bonus", merchant: "S-Bonus" }),
  tx({ bookingDate: "2026-04-10", amountCents: 700, category: "bonus", merchant: "S-Bonus" }),
].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate));

describe("fixedPayments and bonusPayments", () => {
  const ctx = createContext(rows, [checking], "2026-10-09");
  const marks = [{ subject: "merchant:Spotify", mark: "cancelled" as const, markedAt: "2026-08-01T10:00:00Z" }];
  const r = buildReports({ ctx, range, balances: [], inputs: { ...NO_INPUTS, marks } }, ["fixedPayments", "bonusPayments"]);

  it("lists the monthly payees as the Vuosi card does, then the ones that stopped, with a dot per month", () => {
    const f = r.fixedPayments;
    expect(f.months).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
    expect(f.payees.map((p) => [p.name, p.active])).toEqual([["Elisa", true], ["Spotify", true], ["Old Gym", false]]);
    expect(f.activeCount).toBe(2);
    expect(f.payees[0]).toMatchObject({ paid: [true, true, true, true, true, true], start: "2026-05-05", last: "2026-10-05", nowCents: 3299, riseCents: 300 });
    expect(f.payees[0]!.steps).toEqual([{ date: "2026-05-05", cents: 2999 }, { date: "2026-08-05", cents: 3299 }]);
    expect(f.payees[2]).toMatchObject({ paid: [true, true, true, false, false, false], last: "2026-07-03", riseCents: null });
  });

  it("names the charges after a Lopetettu mark", () => {
    const [elisa, spotify] = r.fixedPayments.payees;
    expect(elisa!.afterStop).toBeNull();
    expect(spotify!.afterStop).toEqual({ since: "2026-08-01", count: 2, cents: 2 * 1199 });
  });

  it("stacks the bonus payments by month, largest first, inside the range only", () => {
    const b = r.bonusPayments;
    expect(b.months.map((m) => m.paymentsCents)).toEqual([[], [5000, 3000], [], [1000], [], []]);
    expect(b.months.map((m) => m.totalCents)).toEqual([0, 8000, 0, 1000, 0, 0]);
    expect(b.totalCents).toBe(9000);
    expect(b.count).toBe(3);
  });
});
