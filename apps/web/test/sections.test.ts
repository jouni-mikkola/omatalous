import { describe, expect, it } from "vitest";
import { REPORT_SECTIONS } from "../src/pages/reports/registry.ts";
import type { ReportContext } from "../src/pages/reports/types.ts";

/** A context with only the parts a test reads: the sections look at nothing else. */
const context = (data: Record<string, unknown>, accounts: unknown[] = []): ReportContext => ({ data, meta: { today: "2026-10-11", accounts }, range: { from: "2026-08-01", to: "2026-08-31" }, exportHref: () => "/export.csv" }) as unknown as ReportContext;

/** The sections that stay (docs/design/README.md, section 2). */
const SECTION_IDS = ["bonus", "erittely", "lainat", "lainojen-maksut", "rahan-kulku", "saldot", "tulot", "tulot-ja-menot", "verovuosi", "yhteiset-menot"];

describe("the page of a section", () => {
  /** What every section needs to be visible: the page has them all. */
  const full = () =>
    context({
      balances: { accounts: [{}] },
      loans: { saved: 1 },
      taxYear: { income: { types: [{}] }, refunds: { rows: [] }, interest: { rows: [] }, loanPayments: [], household: { rows: [] }, residual: { rows: [] } },
    }, [{}]);
  const ids = (page: "month" | "bills" | "balances" | "reports" | "optimise" | "settings") => {
    const ctx = full();
    return REPORT_SECTIONS.filter((s) => s.page === page && (s.visible?.(ctx) ?? true)).map((s) => s.id);
  };

  it("every section names one, and each page shows the sections that name it", () => {
    expect(REPORT_SECTIONS.map((x) => x.id).sort()).toEqual(SECTION_IDS);
    expect(ids("bills")).toEqual([]);
    expect(ids("settings")).toEqual([]);
    // Yhteiset menot needs a joint account the user is weighted in, which the full answer does not have
    expect(ids("reports")).not.toContain("yhteiset-menot");
    expect(ids("balances")).toEqual(["saldot", "lainat"]);
    expect(ids("reports")).not.toContain("saldot");
    // the parts of a category come only from an add-on module
    expect(ids("reports")).not.toContain("osittain");
  });

  it("Yhteiset menot shows only for a user who is weighted in a joint account", () => {
    const section = REPORT_SECTIONS.find((s) => s.id === "yhteiset-menot")!;
    const ctx = (users: { userId: string; weight: number }[], split?: "unknown") => ({ meta: { user: { id: "u1" }, accounts: [{ use: { users, split } }] } }) as unknown as ReportContext;
    expect(section.visible?.(ctx([{ userId: "u1", weight: 50 }, { userId: "u2", weight: 50 }]))).toBe(true);
    // a near miss: she is named with no weight, or alone
    expect(section.visible?.(ctx([{ userId: "u1", weight: 0 }, { userId: "u2", weight: 100 }]))).toBe(false);
    expect(section.visible?.(ctx([{ userId: "u1", weight: 100 }]))).toBe(false);
  });

  it("Yhteiset menot stays hidden while the split of the joint account is not said", () => {
    const section = REPORT_SECTIONS.find((s) => s.id === "yhteiset-menot")!;
    const ctx = (split?: "unknown") => ({ meta: { user: { id: "u1" }, accounts: [{ use: { users: [{ userId: "u1", weight: 1 }, { userId: "u2", weight: 1 }], split } }] } }) as unknown as ReportContext;
    expect(section.visible?.(ctx("unknown"))).toBe(false);
    expect(section.visible?.(ctx())).toBe(true);
  });

  it("Rahan lähteet ja käyttö shows only when credit or savings moved", () => {
    const section = REPORT_SECTIONS.find((s) => s.id === "rahan-kulku")!;
    const ctx = (sources: { id: string; cents: number }[], uses: { id: string; cents: number }[] = []) => context({ moneyFlow: { totalCents: 300_000, sources, uses } });
    expect(section.visible?.(ctx([{ id: "earned", cents: 300_000 }, { id: "credit", cents: 0 }], [{ id: "stayed", cents: 100_000 }]))).toBe(false);
    expect(section.visible?.(ctx([{ id: "credit", cents: 1_000 }]))).toBe(true);
    expect(section.visible?.(ctx([], [{ id: "saved", cents: 50_000 }]))).toBe(true);
  });

  it("a page renders only its own sections", () => {
    expect(ids("optimise")).toEqual([]);
  });
});
