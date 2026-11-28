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
});
