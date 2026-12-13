/**
 * Laskut: the calendar puts each bill of the month on its day with its state, names a tapped bill in the row under the grid and
 * tells the page, and the twelve bars change the month.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import "./fixed-clock.ts";
import { BillCalendar } from "../src/components/bills/BillCalendar.tsx";
import { bill, calendar, month } from "./bill-calendar-fixture.ts";

afterEach(cleanup);

const TODAY = "2026-12-09";
const december = month(
  "2026-12",
  [
    bill({ date: "2026-12-02", payee: "Vesi", cents: 18_000, state: "paid", diffCents: 1_800, seriesId: "s-water" }),
    bill({ date: "2026-12-05", payee: "Nettiyhtiö", cents: 3_000, state: "missed" }),
    bill({ date: "2026-12-12", payee: "Sähkö", cents: 13_000, state: "estimate" }),
    bill({ date: "2026-12-12", payee: "Kortti", cents: 900, onCard: true }),
    bill({ date: "2026-12-10", payee: "Palkka", cents: 300_000, kind: "income", category: "salary" }),
  ],
  { paidCents: 18_000, paidCount: 1, billsCents: 13_000, estimateCents: 13_000, wholeBillsCents: 31_000 },
);
const february = month("2027-02", [bill({ date: "2027-02-15", payee: "Vakuutus", cents: 15_000 })], { billsCents: 15_000, wholeBillsCents: 15_000 });
const plain = (text: string | null) => (text ?? "").replace(/[  ]/g, " ");
const show = (onPick = vi.fn()) => ({ onPick, ...render(createElement(BillCalendar, { calendar: calendar([december, february]), history: new Map([["s-water", [15_000, null, 16_000, 17_000, 18_000]]]), today: TODAY, action: null, onPick })) });

describe("Laskut: the calendar", () => {
  it("draws a block for each bill with its state, marks the pay day and today, and leaves out what a card pays", () => {
    const { container } = show();
    expect([...container.querySelectorAll(".bg-block")].map((b) => b.getAttribute("data-state"))).toEqual(["paid", "missed", "estimate"]);
    expect(container.querySelectorAll(".bg-cell[data-pay]")).toHaveLength(1);
    expect(container.querySelector(".bg-cell[data-today]")!.textContent).toContain("9");
    expect(container.querySelector(".bg-delta")).toBeNull();
    expect([...container.querySelectorAll(".bc-legend li")].map((li) => li.textContent)).toEqual(["Maksettu", "Tiedossa", "Arvio", "Ei tullut"]);
    const readout = plain(container.querySelector(".bc-readout")!.textContent);
    expect(readout).toContain("Laskut joulukuu");
    expect(readout).toContain("310,00 €");
    expect(readout).toContain("Maksettu180,00 €");
    expect(readout).toContain("Maksamatta130,00 €");
  });

  it("names a tapped bill with its state and last sums, tells the page, and lets go on a second tap", () => {
    const { container, onPick } = show();
    const block = container.querySelectorAll<HTMLElement>(".bg-block")[0]!;
    fireEvent.click(block);
    const row = plain(container.querySelector(".bc-pick")!.textContent);
    expect(row).toContain("Vesi");
    expect(row).toContain("Maksettu +18 € tavallisesta");
    expect(row).toContain("Viimeksi 160 € · 170 € · 180 €");
    expect(onPick).toHaveBeenLastCalledWith("s-water");
    fireEvent.click(block);
    expect(container.querySelector(".bc-pick")!.textContent).toBe("");
    expect(onPick).toHaveBeenLastCalledWith(null);
  });

  it("shows another month's bills when its bar is tapped", () => {
    const { container } = show();
    expect(container.querySelectorAll(".mb-bar")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: /^helmi/i }));
    expect([...container.querySelectorAll(".bg-block")].map((b) => b.getAttribute("aria-label"))).toEqual([expect.stringContaining("Vakuutus")]);
    expect(plain(container.querySelector(".bc-readout")!.textContent)).toContain("Laskut helmikuu");
  });
});
