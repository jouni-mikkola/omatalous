/**
 * Raportit > Verovuosi: the tax-year panel has no explanation lines and names the days it covers in its caption.
 */
import { cleanup, render, screen, within } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import "@banking/core/late";
import { hasTaxRows, TaxYearSheet } from "../src/pages/reports/sections/TaxYear.tsx";
import type { ReportsData } from "../src/types.ts";
import "./fixed-clock.ts";

afterEach(cleanup);

const plain = (s: string | null) => (s ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();
const row = (id: string, name: string, cents: number) => ({ id, date: "2025-03-14", name, cents });

type Tax = ReportsData["taxYear"];
const taxReport = (partial: boolean): Tax =>
  ({
    year: partial ? 2026 : 2025,
    // A year in progress is the running year of the fixed clock (2026-11-11), whose days a date writes without the year.
    range: partial ? { from: "2026-01-01", to: "2026-11-11" } : { from: "2025-01-01", to: "2025-12-31" },
    partial,
    dataFrom: null,
    income: { totalCents: 0, earnedCents: 0, claimsCents: 0, otherCents: 0, types: [] },
    refunds: { cents: 40000, rows: [row("r1", "Verotoimisto", 40000)] },
    residual: { cents: -12000, rows: [row("r2", "Verotoimisto", -12000)] },
    interest: { cents: 0, rows: [] },
    loanPayments: [],
    household: { cents: -9000, rows: [row("r3", "Siivouspalvelu", -9000)] },
  });

const showTax = (r: Tax) => render(createElement(TaxYearSheet, { r, label: (id: string) => id }));

describe("Verovuoden rivit", () => {
  it("has no explanation line, a year in progress included, and every part keeps its rows", () => {
    const { container } = showTax(taxReport(true));
    expect(container.querySelector(".sheet-note")).toBeNull();
    expect(plain(container.textContent)).not.toContain("Vuosi on kesken");
    for (const name of ["Veronpalautukset", "Jäännösverot", "Rivit, jotka voivat liittyä kotitalousvähennykseen"]) expect(screen.getByRole("table", { name })).toBeTruthy();
  });

  it("keeps an empty year visible without offering an empty download", () => {
    const r = taxReport(false);
    const empty = { rows: [], cents: 0 };
    showTax({ ...r, refunds: empty, residual: empty, household: empty });
    expect(screen.getByText(/Vuodelta 2025/)).toBeTruthy();
    expect(screen.queryByText("Lataa CSV")).toBeNull();
  });

  it("compares income sources inside their own subtotal, with cents still readable", () => {
    const income: Tax["income"] = {
      totalCents: 40000, earnedCents: 40000, claimsCents: 0, otherCents: 0,
      types: [
        { type: "salary", label: "Palkka", group: "salary", earned: true, totalCents: 30000 },
        { type: "other_pay", label: "Muu palkka", group: "extra_pay", earned: true, totalCents: 10000 },
      ],
    };
    const { container } = showTax({ ...taxReport(true), income });
    const bars = container.querySelectorAll<HTMLElement>(".rt-bar-track > span");
    expect(Array.from(bars, (bar) => Number.parseFloat(bar.style.width))).toEqual([75, 25]);
    expect(plain(container.textContent)).toContain("300,00 €");
  });

  it("shows the earned income by source with its total and the other money in apart, as the printed sheet and the CSV carry it", () => {
    const types: Tax["income"]["types"] = [
      { type: "salary", label: "Palkka", group: "salary", earned: true, totalCents: 3_000_000 },
      { type: "investment", label: "Osingot ja korot", group: "other", earned: false, totalCents: 120_050 },
      { type: "expense_claim", label: "Matka- ja kulukorvaukset", group: "not_earned", earned: false, totalCents: 20_000 },
    ];
    const { container } = showTax({ ...taxReport(false), income: { totalCents: 3_140_050, earnedCents: 3_000_000, claimsCents: 20_000, otherCents: 120_050, types } });
    const table = screen.getByRole("table", { name: "Palkat, eläkkeet ja etuudet lähteittäin" });
    const text = plain(table.textContent);
    expect(text).toContain("Palkka");
    expect(text).toContain("30 000,00 €");
    expect(text).not.toContain("Osingot ja korot");
    expect(text).toMatch(/Yhteensä\s*30 000,00 €/);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    const other = plain(screen.getByRole("table", { name: "Muu raha sisään" }).textContent);
    expect(other).toContain("Osingot ja korot");
    expect(other).toMatch(/Yhteensä\s*1 200,50 €/);
    expect(other).not.toContain("Matka-");
    const claims = plain(screen.getByRole("table", { name: "Kulukorvaukset" }).textContent);
    expect(claims).toMatch(/Yhteensä\s*200,00 €/);
    expect(plain(container.querySelector(".hero-figure")?.textContent ?? "")).toContain("30 000");
  });

  it("names the days it covers in the caption, for a year in progress and a whole one", () => {
    const part = showTax(taxReport(true));
    expect(plain(part.container.querySelector(".ms-label")!.textContent)).toBe("Tilille maksetut palkat, eläkkeet ja etuudet 1.1.–11.11.2026");
    cleanup();
    const whole = showTax(taxReport(false));
    expect(plain(whole.container.querySelector(".ms-label")!.textContent)).toBe("Tilille maksetut palkat, eläkkeet ja etuudet 1.1.–31.12.2025");
  });

  it("shows an interest sum that is not known as unknown, never 0, also with no interest row", () => {
    const unknown: Tax = { ...taxReport(true), interest: { cents: null, rows: [] }, loanPayments: [{ category: "mortgage", cents: 138_200, count: 1 }] };
    const onlyUnknown = { ...unknown, refunds: { cents: 0, rows: [] }, residual: { cents: 0, rows: [] }, loanPayments: [], household: { cents: 0, rows: [] } };
    expect(hasTaxRows(onlyUnknown)).toBe(true);
    showTax(unknown);
    const text = plain(screen.getByRole("table", { name: "Lainojen ja luottojen korot" }).textContent);
    expect(text).toMatch(/Yhteensä\s*–/);
    expect(text).not.toContain("0,00 €");
  });
});
