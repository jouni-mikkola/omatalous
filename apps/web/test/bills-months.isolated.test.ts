/** Laskut: the calendar stands whenever the page lists anything, also when no month has a bill it counts, and tells no average. */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Meta } from "../src/types.ts";
import { bill, calendar, month } from "./bill-calendar-fixture.ts";

let reports: unknown = null;
vi.mock("../src/hooks.ts", async (orig) => ({
  ...(await orig<typeof import("../src/hooks.ts")>()),
  useApi: (path: string) => ({ data: path.startsWith("/api/recurring") ? { series: [], marks: [] } : path.startsWith("/api/reports") ? reports : null, error: null, loading: false, reload: () => {} }),
}));

const { Bills } = await import("../src/pages/Bills.tsx");
const meta = { accounts: [], sharedAccounts: [], categories: [], today: "2026-10-11" } as unknown as Meta;
const html = () => renderToStaticMarkup(createElement(Bills, { meta, scope: "own" })).replace(/[  ]/g, " ");
const answer = (cal: ReturnType<typeof calendar>) => ({ billCalendar: cal, upcoming: { manual: [] }, fixedCosts: { monthlyCents: 0, rows: [] }, fixedPayments: { months: [], payees: [], activeCount: 0 } });

describe("Laskut: the calendar", () => {
  it("is there, with a noun heading, when only a pay is listed", () => {
    const pay = bill({ date: "2026-10-25", payee: "Työnantaja", kind: "income", cents: 300_000 });
    reports = answer(calendar([month("2026-10", [pay], { incomeCents: 300_000 }), month("2026-11", []), month("2026-12", [])]));
    const out = html();
    expect(out).toContain('aria-label="Laskut kalenterina"');
    expect(out).toContain("Laskut</h2>");
    expect(out).not.toContain("Tulevat maksut");
    // "Lisää lasku" is in the head of the panel
    expect(out).toContain("Lisää lasku");
  });

  it("tells the running month, a block for each bill of it, and no figure of a year or an average month", () => {
    const power = bill({ date: "2026-10-20", cents: 5_000 });
    const rent = bill({ date: "2026-12-05", payee: "Vuokra", cents: 90_000 });
    reports = answer(
      calendar(
        [month("2026-10", [power], { billsCents: 5_000, wholeBillsCents: 5_000, billDays: [{ date: "2026-10-20", cents: 5_000 }] }), month("2026-11", []), month("2026-12", [rent], { billsCents: 90_000, wholeBillsCents: 90_000, billDays: [{ date: "2026-12-05", cents: 90_000 }] })],
        { billsCents: 95_000, perMonthCents: 7_917, yearlyCents: 60_000, reserveMonthlyCents: 5_000 },
      ),
    );
    const out = html();
    expect(out).toContain("Laskut lokakuu 2026");
    expect(out.match(/class="bg-block"/g)).toHaveLength(1);
    expect(out).not.toMatch(/Noin|kuussa|12 kuukaudessa|Varaa kuukaudessa/);
  });
});
