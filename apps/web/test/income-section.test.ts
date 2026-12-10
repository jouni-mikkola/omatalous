import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@banking/core/late";
import { page } from "../src/pages/reports/pages/Income.tsx";
import { page as flowPage } from "../src/pages/reports/pages/Flow.tsx";
import { page as taxPage } from "../src/pages/reports/pages/Tax.tsx";
import { section as incomeTypes } from "../src/pages/reports/sections/Income.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";
import { t } from "../src/text.ts";

// Tulot ja menot is the months and the bonus payments; the sources and uses with the income types (Rahan käyttö) and the tax year rows
// (Verovuosi) are tabs of their own on Raportit, not on Asetukset > Vienti ja tuonti.
describe("Raportit: Tulot ja menot", () => {
  it("has the months and the bonus, and the other tabs hold the picture of sources and uses with the income types and the tax year", () => {
    expect(page.title).toBe("Tulot ja menot");
    expect(page.sections.map((s) => s.id)).toEqual(["tulot-ja-menot", "bonus"]);
    expect(flowPage.title).toBe("Rahan käyttö");
    expect(flowPage.sections.map((s) => s.id)).toEqual(["rahan-kulku", "tulot"]);
    expect(flowPage.sections[0]!.reports).toEqual(["moneyFlow", "spendingMonths"]);
    expect(taxPage.title).toBe("Verovuosi");
    expect(taxPage.sections.map((s) => s.id)).toEqual(["verovuosi"]);
  });
  it("lists each income type with its share and sum, and no total row of another range", () => {
    const payer = { payer: "Testi Oy", totalCents: 300_000, payments: 1, usualCents: 300_000, lastDate: "2026-08-25", nextDate: null, rows: [{ id: "a", date: "2026-08-25", amountCents: 300_000 }] };
    const type = (id: string, label: string, totalCents: number, shareOfAll: number) => ({ type: id, label, totalCents, shareOfAll, payers: id === "salary" ? [payer] : [] });
    const income = { totalCents: 400_000, months: [{ month: "2026-09", complete: false, totalCents: 20_000 }], types: [type("salary", "Palkka", 300_000, 0.75), type("benefit", "Etuus", 100_000, 0.25)] };
    const ctx = { data: { income }, range: { from: "2026-08-01", to: "2026-08-31" }, meta: { today: "2026-09-02", accounts: [] }, exportHref: () => "/export.csv" } as unknown as ReportContext;
    const html = renderToStaticMarkup(createElement(incomeTypes.Component, { ctx })).replace(/[  ]/g, " ");
    for (const text of ["Tulolajit", "Tulolaji", "Osuus", "Palkka", "Etuus", "75 %", "3 000,00 €", "Yhteensä"]) expect(html).toContain(text);
    expect(html).not.toContain("4 000,00 €");
    // the sums hold the month in progress, which the page's other figures leave out: the list says so
    expect(html).toContain("keskeneräisen kuukauden (syyskuu)");
    expect(incomeTypes.visible!(ctx)).toBe(true);
  });
  it("the picture has its own heading", () => {
    expect(t("rpt.mf_title")).toBe("Rahan lähteet ja käyttö");
  });
});
