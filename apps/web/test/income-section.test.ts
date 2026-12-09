import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "@banking/core/late";
import { page } from "../src/pages/reports/pages/Income.tsx";
import { section as incomeTypes } from "../src/pages/reports/sections/Income.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";
import { t } from "../src/text.ts";

// The page is Tulot ja menot: the twelve months first, then the picture of sources and uses. The tax year rows are an
// export and stand on Raportit, not on Asetukset > Vienti ja tuonti.
describe("Raportit: Tulot ja menot", () => {
  it("is named Tulot ja menot and has the months, the income types, the picture of sources and uses and the tax year", () => {
    expect(page.title).toBe("Tulot ja menot");
    expect(page.sections.map((s) => s.id)).toEqual(["tulot-ja-menot", "tulot", "rahan-kulku", "verovuosi"]);
    expect(page.sections[2]!.reports).toEqual(["moneyFlow", "spendingMonths"]);
  });
  it("lists each income type with its share and sum, and no total row of another range", () => {
    const payer = { payer: "Testi Oy", totalCents: 300_000, payments: 1, usualCents: 300_000, lastDate: "2026-08-25", nextDate: null, rows: [{ id: "a", date: "2026-08-25", amountCents: 300_000 }] };
    const type = (id: string, label: string, totalCents: number, shareOfAll: number) => ({ type: id, label, totalCents, shareOfAll, payers: id === "salary" ? [payer] : [] });
    const income = { totalCents: 400_000, types: [type("salary", "Palkka", 300_000, 0.75), type("benefit", "Etuus", 100_000, 0.25)] };
    const ctx = { data: { income }, range: { from: "2026-08-01", to: "2026-08-31" }, meta: { today: "2026-09-02", accounts: [] }, exportHref: () => "/export.csv" } as unknown as ReportContext;
    const html = renderToStaticMarkup(createElement(incomeTypes.Component, { ctx })).replace(/[  ]/g, " ");
    for (const text of ["Tulolajit", "Tulolaji", "Osuus", "Palkka", "Etuus", "75 %", "3 000,00 €", "Yhteensä"]) expect(html).toContain(text);
    expect(html).not.toContain("4 000,00 €");
    expect(incomeTypes.visible!(ctx)).toBe(true);
  });
  it("the picture has its own heading", () => {
    expect(t("rpt.mf_title")).toBe("Rahan lähteet ja käyttö");
  });
});
