/** Raportit > Menojen erittely: the picked month's categories at the top level, the category's columns and payees one level down. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { section } from "../src/pages/reports/sections/Explorer.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";

afterEach(cleanup);

const MONTHS = ["2026-08", "2026-09", "2026-10", "2026-11"];
const housing = [100_000, 100_000, 100_000, 100_000];
const food = [30_000, 30_000, 40_000, 50_000];
const spendingMonths = {
  months: MONTHS,
  complete: [true, true, true, true],
  totals: MONTHS.map((_, i) => housing[i]! + food[i]!),
  previousTotals: MONTHS.map(() => null),
  categories: [
    { category: "housing", label: "Vuokra ja vastike", group: "Asuminen", tint: 1, values: housing, previous: MONTHS.map(() => null), monthPayees: MONTHS.map(() => []), otherMonthCents: MONTHS.map(() => 0) },
    { category: "groceries", label: "Ruoka", group: "Ruoka", tint: 2, values: food, previous: MONTHS.map(() => null), monthPayees: MONTHS.map(() => [{ name: "K-Market", cents: 50_000, count: 3 }]), otherMonthCents: MONTHS.map(() => 0) },
  ],
};
const cashflowMonths = { months: MONTHS.map((month) => ({ month, incomeCents: 200_000 })) };
const show = (address: string) => {
  const ctx = { meta: { today: "2026-11-30", accounts: [{ id: "acc-1" }], sharedAccounts: [] }, scope: "own", running: "2026-12", address: new URLSearchParams(address), data: { spendingMonths, cashflowMonths } } as unknown as ReportContext;
  return render(createElement(section.Component, { ctx })).container;
};
const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

describe("Menojen erittely", () => {
  it("opens on the newest whole month's categories, with no chart and no group list", () => {
    const c = show("q=erittely");
    expect(c.querySelector(".stk-col")).toBeNull();
    expect([...c.querySelectorAll(".mf-month")].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false", "false", "true"]);
    const rows = [...c.querySelectorAll(".ms-group")].map((r) => flat(r.textContent));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("Vuokra ja vastike");
    expect(rows[1]).toContain("Ruoka");
    expect(c.querySelector(".ms-group")!.getAttribute("href")).toBe("#/reports?q=erittely&c=housing&m=2026-11");
  });

  it("a category has its own columns and the payees of the picked month", () => {
    const c = show("q=erittely&c=groceries&m=2026-11");
    expect(c.querySelectorAll(".stk-col")).toHaveLength(4);
    expect(c.querySelector(".mf-month")).toBeNull();
    expect(flat(c.querySelector(".ex-payee")!.textContent)).toContain("K-Market");
  });

  it("picking a month in the row changes the address to it", () => {
    const c = show("q=erittely");
    fireEvent.click(c.querySelectorAll(".mf-month")[1]!);
    expect(window.location.hash).toBe("#/reports?q=erittely&m=2026-09");
  });
});
