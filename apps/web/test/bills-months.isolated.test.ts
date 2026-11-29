/** Laskut: the picture of the months stands whenever the page lists anything, also when no month has a bill it counts. */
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
const answer = (cal: ReturnType<typeof calendar>) => ({ billCalendar: cal, upcoming: { manual: [] }, fixedCosts: { monthlyCents: 0, rows: [] } });

describe("Laskut: the picture of the months", () => {
  it("is there, with a noun heading, when only a pay is listed", () => {
    const pay = bill({ date: "2026-10-25", payee: "Työnantaja", kind: "income", cents: 300_000 });
    reports = answer(calendar([month("2026-10", [pay], { incomeCents: 300_000 }), month("2026-11", []), month("2026-12", [])]));
    const out = html();
    // the months to come with no bill are one line, not columns
    expect(out).toContain("Ei laskuja: marraskuu–joulukuu 2026");
    expect(out).toContain("Laskut kuukausittain</h2>");
    expect(out).toContain('aria-label="Laskut kuukausittain"');
    expect(out).not.toContain("Kallein kuukausi");
    expect(out).not.toContain("Tulevat maksut");
    // "Lisää lasku" is in the head of the picture's card while no bar card is there
    expect(out).toContain("Lisää lasku");
  });

  it("names only the months after the last bill and keeps an empty month between bills", () => {
    const power = bill({ date: "2026-12-05", cents: 5_000 });
    reports = answer(calendar([month("2026-10", [], { wholeBillsCents: 1_000 }), month("2026-11", []), month("2026-12", [power], { wholeBillsCents: 5_000 }), month("2027-01", []), month("2027-02", [])]));
    const out = html();
    expect(out).toContain("Ei laskuja: tammikuu–helmikuu 2027");
    expect(out).not.toContain("marraskuu 2026–");
  });

  it("tells the year's bills, the next month, the dearest month, what is left after the next month and the reserve, and draws the picked month by day", () => {
    const power = bill({ date: "2026-10-20", cents: 5_000 });
    const rent = bill({ date: "2026-12-05", payee: "Vuokra", cents: 90_000 });
    const pay = bill({ date: "2026-11-25", payee: "Työnantaja", kind: "income", cents: 300_000 });
    reports = answer(
      calendar(
        [
          month("2026-10", [power], { billsCents: 5_000, wholeBillsCents: 5_000 }),
          month("2026-11", [pay], { billsCents: 20_000, wholeBillsCents: 20_000, incomeCents: 300_000, afterCents: 280_000 }),
          month("2026-12", [rent], { billsCents: 90_000, wholeBillsCents: 90_000 }),
        ],
        { billsCents: 115_000, perMonthCents: 9_583, yearlyCents: 60_000, reserveMonthlyCents: 5_000, next: { month: "2026-11", billsCents: 20_000, debtCents: 8_000 }, dearest: { month: "2026-12", billsCents: 90_000 } },
      ),
    );
    const out = html().replace(/[  ]/g, " ");
    expect(out).toContain("erääntyy 200 €, josta lainat ja kortit 80 €.");
    expect(out).toContain("Kallein kuukausi on joulukuu 2026, 900 €.");
    expect(out).toContain("Laskut 12 kuukaudessa");
    expect(out).toContain("Noin 96 € kuussa");
    expect(out).toContain(">2 800<");
    expect(out).toContain("Varaa kuukaudessa harvoin tuleviin");
    expect(out).toContain("600 € vuodessa");
    expect(out).toContain("Laskut päivittäin, lokakuu 2026");
  });
});
