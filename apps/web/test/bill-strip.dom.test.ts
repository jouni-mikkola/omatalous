/**
 * Laskut: the strip puts each bill still to pay on its day as a block, marks the pays, and its readout tells the running month at
 * rest and the one day under the keys.
 */
import type { BillsBeforePayday } from "@banking/core";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import "./fixed-clock.ts";
import { BillStrip } from "../src/components/bills/BillStrip.tsx";
import { bill, calendar, month } from "./bill-calendar-fixture.ts";

afterEach(cleanup);

const TODAY = "2026-12-09";
const rows = [
  bill({ date: "2026-12-02", payee: "Vesi", cents: 18_000, state: "paid" }),
  bill({ date: "2026-12-12", payee: "Sähkö", cents: 13_000 }),
  bill({ date: "2026-12-12", payee: "Kortti", cents: 900, onCard: true }),
  bill({ date: "2026-12-10", payee: "Palkka", cents: 300_000, kind: "income", category: "salary" }),
  bill({ date: "2026-12-15", payee: "Kortin hyvitys", cents: 1_103, kind: "income", category: "reimbursements" }),
];
const december = month("2026-12", rows, { paidCents: 18_000, billsCents: 13_000, wholeBillsCents: 31_000, billDays: [{ date: "2026-12-12", cents: 13_000 }] });
const before: BillsBeforePayday = { payday: "2026-12-20", moneyCents: 5_000, bills: [], billsCents: 13_000, savingCents: 0, coveredCents: 5_000, missingCents: 8_000, leftOverCount: 1 };
const plain = (text: string | null) => (text ?? "").replace(/[  ]/g, " ");
const strip = () => render(createElement(BillStrip, { calendar: calendar([december]), before, today: TODAY, action: null }));

describe("Laskut: the strip", () => {
  it("draws a block for each bill still to pay and marks the pay, and leaves out what is paid or on a card", () => {
    const { container } = strip();
    expect(container.querySelectorAll(".bs-seg")).toHaveLength(1);
    expect(container.querySelectorAll(".bs-pay")).toHaveLength(1);
    expect(container.querySelectorAll(".bs-day")).toHaveLength(23);
  });

  it("tells the running month at rest: the month's bills, what is paid and what is still to pay, and the sum before payday", () => {
    const { container } = strip();
    const readout = plain(container.querySelector(".bs-readout")!.textContent);
    expect(readout).toContain("Laskut joulukuu");
    expect(readout).toContain("310 €");
    expect(readout).toContain("Maksettu180 €");
    expect(readout).toContain("Maksamatta130 €");
    expect(readout).toContain("Ennen palkkaa");
  });

  it("steps by the keys to the days that have a bill or a pay and tells that day's rows", () => {
    const { container } = strip();
    const plot = container.querySelector(".bs-plot")!;
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    expect(plain(container.querySelector(".bs-rows")!.textContent)).toContain("Palkka");
    fireEvent.keyDown(plot, { key: "ArrowRight" });
    const readout = plain(container.querySelector(".bs-readout")!.textContent);
    expect(readout).toContain("130 €");
    expect(readout).toContain("Sähkö");
    expect(readout).not.toContain("Kortti");
    fireEvent.keyDown(plot, { key: "Escape" });
    expect(plain(container.querySelector(".bs-readout")!.textContent)).toContain("Laskut joulukuu");
  });
});
