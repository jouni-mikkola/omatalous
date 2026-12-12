import type { QuestionId } from "@banking/core";
import { describe, expect, it } from "vitest";
import "@banking/core/late";
import { annualRange } from "../src/pages/reports/range.ts";
import { questionOf } from "../src/pages/reports/More.tsx";
import { reportHref } from "../src/pages/reports/Frame.tsx";
import { REPORT_PAGES } from "../src/pages/reports/registry.ts";

describe("the question Raportit opens", () => {
  it("uses calendar years for annual links, including old anchors, even in January", () => {
    const range = (search: string, anchor?: string) => annualRange(new URLSearchParams(search), anchor, { today: "2027-01-03", anchor: "2027-01-03" });
    expect(range("q=verovuosi&period=3m")).toEqual({ from: "2027-01-01", to: "2027-01-03" });
    expect(range("period=last-year", "verovuosi")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
    expect(range("q=tulot&period=12m", "verovuosi")).toEqual(range("q=verovuosi"));
    expect(range("q=verovuosi", "tulot")).toBeNull();
    expect(range("q=erittely&period=3m")).toBeNull();
  });
  it("keeps the import year and its previous year when the file is old", () => {
    const meta = { today: "2027-01-03", anchor: "2025-11-30" };
    const year = (period: string) => annualRange(new URLSearchParams({ q: "verovuosi", period }), undefined, meta);
    expect(year("year")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(year("last-year")).toEqual({ from: "2024-01-01", to: "2024-12-31" });
  });
  it("uses the first open report for a hidden anchor overriding an annual request", () => {
    expect(questionOf(["tulot", "verovuosi"], "verovuosi", "yhteiset-menot")).toBe("tulot");
  });
  const all: QuestionId[] = ["tulot", "erittely"];
  it("a bare address opens the first report with something to show", () => {
    expect(questionOf(all, null, undefined)).toBe("tulot");
    expect(questionOf(["erittely"], null, undefined)).toBe("erittely");
  });
  it("an asked question opens", () => {
    expect(questionOf(all, "erittely", undefined)).toBe("erittely");
  });
  // Kuukausi repeated Yhteenveto and is gone: its question is no report any more
  it("the month question of an old address opens the first report", () => {
    expect(questionOf(all, "kuukausi", undefined)).toBe("tulot");
  });
  it("a question that has gone falls back to the first open one", () => {
    expect(questionOf(all, "kertaostot", undefined)).toBe("tulot");
  });
  it("the section an anchor names opens its report", () => {
    expect(questionOf(["tulot", "erittely", "yhteiset"], "tulot", "erittely")).toBe("erittely");
    expect(questionOf(["tulot", "erittely", "yhteiset"], null, "tulot-ja-menot")).toBe("tulot");
  });
});

describe("the reports of Raportit", () => {
  it("are Tulot ja menot, Menojen erittely, Rahan käyttö, Verovuosi and Yhteiset menot, in that order", () => {
    expect(REPORT_PAGES.map((p) => ({ id: p.id, title: p.title }))).toEqual([
      { id: "tulot", title: "Tulot ja menot" },
      { id: "erittely", title: "Menojen erittely" },
      { id: "kaytto", title: "Rahan käyttö" },
      { id: "verovuosi", title: "Verovuosi" },
      { id: "yhteiset", title: "Yhteiset menot" },
    ]);
  });
  it("a report's address names its question and keeps the period", () => {
    expect(reportHref("erittely", "6m")).toBe("#/reports?q=erittely&period=6m");
    expect(reportHref("yhteiset", null)).toBe("#/reports?q=yhteiset");
  });
});
