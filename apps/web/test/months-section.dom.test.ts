/** Raportit > Tulot ja menot: the months as stacked columns of spending with the income as a line, one month picked for the list under it. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { section } from "../src/pages/reports/sections/Months.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";

afterEach(cleanup);

const flat = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();

const MONTHS = ["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];
// housing 100 000 a month, and a car of 900 000 in the third month, in the group of Liikkuminen; the rest is 20 000
const housing = MONTHS.map(() => 100_000);
const moving = MONTHS.map((_, i) => (i === 2 ? 900_000 : 30_000));
const rest = MONTHS.map(() => 20_000);
const movingLarge = MONTHS.map((_, i) => (i === 2 ? 900_000 : 0));
const none = MONTHS.map(() => 0);

const spendingMonths = {
  months: MONTHS,
  complete: MONTHS.map((_, i) => i < 11),
  totals: MONTHS.map((_, i) => housing[i]! + moving[i]! + rest[i]!),
  groups: [
    { group: "Asuminen", label: "Asuminen", tint: 1, values: housing, large: none },
    { group: "Liikkuminen", label: "Liikkuminen", tint: 2, values: moving, large: movingLarge },
    { group: "Muut", label: "Muut", tint: null, values: rest, large: none },
  ],
  categories: [
    { category: "housing", label: "Vuokra ja vastike", group: "Asuminen", tint: 1, values: housing, large: none },
    { category: "vehicle_purchase", label: "Auton osto", group: "Liikkuminen", tint: null, values: moving, large: movingLarge },
    { category: "other", label: "Muut menot", group: "Muut", tint: null, values: rest, large: none },
  ],
};
const cashflowMonths = { months: MONTHS.map((month) => ({ month, incomeCents: 200_000 })) };
const ctx = { meta: { today: "2026-11-11", accounts: [{ id: "acc-1" }], sharedAccounts: [] }, scope: "own", running: "2026-11", data: { spendingMonths, cashflowMonths } } as unknown as ReportContext;

const show = () => render(createElement(section.Component, { ctx })).container;
const figure = (c: Element) => flat(c.querySelector(".ms-readout .hero-figure")!.textContent);

describe("Tulot ja menot", () => {
  it("is a section of Raportit, shown with an account", () => {
    expect(section.page).toBe("reports");
    expect(section.visible?.(ctx)).toBe(true);
    expect(section.visible?.({ ...ctx, meta: { ...ctx.meta, accounts: [] } } as ReportContext)).toBe(false);
  });

  it("draws a column for each month, a group in the same colour in every column, and starts on the newest whole month", () => {
    const c = show();
    const columns = [...c.querySelectorAll(".stk-col")];
    expect(columns).toHaveLength(12);
    for (const column of columns) {
      const tints = [...column.querySelectorAll(".stk-seg")].map((s) => `${s.getAttribute("data-part")}:${s.getAttribute("data-tint")}`);
      expect(tints).toEqual(["Asuminen:1", "Liikkuminen:2", "Muut:null"]);
    }
    expect(columns[10]!.getAttribute("aria-pressed")).toBe("true");
    expect(figure(c)).toContain("1 500 €");
    expect(flat(c.querySelector(".ms-list .list-title")!.textContent)).toBe("Lokakuu 2026");
  });

  it("picks the month clicked and divides it by group, opening a group into its categories", () => {
    const c = show();
    fireEvent.click(c.querySelectorAll(".stk-col")[2]!);
    // the month of the car: spending 1 020 000 cents
    expect(figure(c)).toContain("10 200 €");
    const rows = [...c.querySelectorAll(".ms-group")].map((b) => flat(b.textContent));
    expect(rows[0]).toContain("Liikkuminen");
    expect(rows.at(-1)).toContain("Muut");
    fireEvent.click(c.querySelectorAll(".ms-group")[0]!);
    expect(c.querySelector(".ms-cats a")!.getAttribute("href")).toMatch(/^#\/transactions\?category=vehicle_purchase&from=\d{4}-\d{2}-01&to=/);
  });

  it("leaves the large purchases out when asked", () => {
    const c = show();
    fireEvent.click(c.querySelectorAll(".stk-col")[2]!);
    fireEvent.click([...c.querySelectorAll(".segmented button")].find((b) => b.textContent === "Ilman isoja hankintoja")!);
    expect(figure(c)).toContain("1 200 €");
  });
});
