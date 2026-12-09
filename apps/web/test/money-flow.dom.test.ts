/** Rahan lähteet ja käyttö (MoneyFlow): the blocks of a side, their names and the colour of a category band. */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import "@banking/core/late";
import { MoneyFlow, MoneyFlowMonths } from "../src/charts/forms/MoneyFlow.tsx";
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
  it("draws each side as a column of blocks, names a large block and colours a tinted band", () => {
    const tintOf = (b: { id: string }) => (b.id === "category:housing" ? 3 : null);
    const { container } = render(createElement(MoneyFlow, { sources, uses, tintOf }));
    const columns = [...container.querySelectorAll(".mf-column")];
    expect(columns).toHaveLength(2);
    expect([...columns[1]!.querySelectorAll(".mf-seg")].map((seg) => seg.getAttribute("data-tint"))).toEqual(["3", null]);
    // the thin credit band is named by the legend only, the large ones in their block
    expect([...columns[0]!.querySelectorAll(".mf-seg-name")].map((n) => n.textContent)).toEqual(["Palkka"]);
    expect([...container.querySelectorAll(".mf-legend .mf-key")].map((k) => k.getAttribute("data-tint"))).toEqual([null, null, "3", null]);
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
    const { container } = render(createElement(MoneyFlow, { sources, uses, href: (b) => (b.id === "earned" ? "#/transactions?kind=income" : null) }));
    expect([...container.querySelectorAll(".mf-legend a")].map((a) => a.getAttribute("href"))).toEqual(["#/transactions?kind=income"]);
  });

  it("tells what the credit covered only when that is less than the credit drawn", () => {
    const shown = (creditCoverCents: number) => {
      const moneyFlow = { from: "2026-01-01", to: "2026-03-31", totalCents: 301_000, sources, uses, months: [], unsplitBy: [], creditPerMonthCents: 333, creditCoverCents };
      const ctx = { data: { moneyFlow }, range: { from: "2026-01-01", to: "2026-03-31" } } as unknown as ReportContext;
      cleanup();
      return [...render(createElement(section.Component, { ctx })).container.querySelectorAll(".strip-label")].map((e) => e.textContent);
    };
    expect(shown(400)).toEqual([t("rpt.mf_credit"), t("rpt.mf_cover")]);
    expect(shown(1_000)).toEqual([t("rpt.mf_credit")]);
  });
});
