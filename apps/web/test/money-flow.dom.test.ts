/** Rahan käyttö (MoneyFlow): the rows of a side, their bars and the colour of a category band. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import "@banking/core/late";
import { MoneyFlowMonths, MoneyFlowSide } from "../src/charts/forms/MoneyFlow.tsx";
import { section } from "../src/pages/reports/sections/MoneyFlow.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";
import { t } from "../src/text.ts";

afterEach(cleanup);

const sources = [
  { id: "earned", label: "Palkka", kind: "income", cents: 300_000 },
  { id: "credit", label: "Luotosta", kind: "drawn", cents: 1_000 },
] as const;
const uses = [
  { id: "category:housing", label: "Asuminen", kind: "spending", cents: 200_000 },
  { id: "stayed", label: "Jäi tileille", kind: "kept", cents: 101_000 },
] as const;

describe("Rahan lähteet ja käyttö", () => {
  it("lists each side with its sum, a bar per band and the colour of a tinted band", () => {
    const tintOf = (b: { id: string }) => (b.id === "category:housing" ? 3 : null);
    const { container } = render(createElement(MoneyFlowSide, { name: "Käyttö", side: uses, totalCents: 301_000, tintOf }));
    expect([...container.querySelectorAll(".mf-rows li .mf-name")].map((n) => n.textContent)).toEqual(["Asuminen", "Jäi tileille"]);
    expect([...container.querySelectorAll(".mf-bar")].map((bar) => bar.getAttribute("data-tint"))).toEqual(["3", null]);
    expect(container.querySelector(".mf-side-head .num")?.textContent?.replace(/\s/g, "")).toContain("3010");
  });

  it("picks a month with a press and returns to the period with the same press or the whole-period chip", () => {
    const picks: (string | null)[] = [];
    const { container, rerender } = render(createElement(MoneyFlowMonths, { months: ["2026-02", "2026-03"], picked: null, onPick: (m) => picks.push(m) }));
    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    fireEvent.click(buttons[2]!);
    rerender(createElement(MoneyFlowMonths, { months: ["2026-02", "2026-03"], picked: "2026-03", onPick: (m) => picks.push(m) }));
    fireEvent.click(container.querySelectorAll("button")[2]!);
    fireEvent.click(container.querySelectorAll("button")[0]!);
    expect(picks).toEqual(["2026-03", null, null]);
  });

  it("links the bands the address names and no others", () => {
    const { container } = render(createElement(MoneyFlowSide, { name: "Lähteet", side: sources, totalCents: 301_000, href: (b) => (b.id === "earned" ? "#/transactions?kind=income" : null) }));
    expect([...container.querySelectorAll(".mf-rows a")].map((a) => a.getAttribute("href"))).toEqual(["#/transactions?kind=income"]);
  });

  it("tells what the credit covered only when that is less than the credit drawn", () => {
    const shown = (creditCoverCents: number) => {
      const moneyFlow = { from: "2026-01-01", to: "2026-03-31", totalCents: 301_000, sources, uses, months: [], unsplitBy: [], creditCoverCents };
      const ctx = { data: { moneyFlow }, range: { from: "2026-01-01", to: "2026-03-31" } } as unknown as ReportContext;
      cleanup();
      return [...render(createElement(section.Component, { ctx })).container.querySelectorAll(".ms-rows li span")].map((e) => e.textContent);
    };
    expect(shown(400)).toEqual([t("rpt.mf_cover")]);
    expect(shown(1_000)).toEqual([]);
  });

  it("says what Menot of Vuosi hold when they differ from the total, and the part paid from savings", () => {
    const line = (spentCents: number, fromSavingsCents: number) => {
      const moneyFlow = { from: "2026-01-01", to: "2026-03-31", totalCents: 301_000, sources, uses, months: [], unsplitBy: [], creditCoverCents: 0, spentCents, fromSavingsCents };
      const ctx = { data: { moneyFlow }, range: { from: "2026-01-01", to: "2026-03-31" } } as unknown as ReportContext;
      cleanup();
      return render(createElement(section.Component, { ctx })).container.querySelector(".ms-panel > p.muted")?.textContent?.replace(/\s/g, "") ?? null;
    };
    expect(line(301_000, 0)).toBeNull();
    expect(line(250_000, 0)).toBe("Menot2500€:kulutusjavelanhoito");
    expect(line(250_000, 40_000)).toBe("Menot2500€:kulutusjavelanhoito,mukanasäästöiltämaksetut400€");
  });
});
