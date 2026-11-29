/** Raportit > Tavoitteet: a category past its target says by how much. Sums are made up. */
import { render } from "@testing-library/react";
import { createElement } from "react";
import { expect, it } from "vitest";
import { section } from "../src/pages/reports/sections/Targets.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";
import "./dom-kit.ts";

const figures = [
  { category: "groceries", targetCents: 40_000, spentCents: 52_500, usualCents: 45_000, overCents: 12_500 },
  { category: "home", targetCents: 20_000, spentCents: 5_000, usualCents: 8_000, overCents: 0 },
];
const ctx = {
  meta: { categories: [{ id: "groceries", label: "Ruoka", kind: "expense" }, { id: "home", label: "Koti", kind: "expense" }] },
  label: (id: string) => (id === "groceries" ? "Ruoka" : "Koti"),
  data: { targets: { targets: figures.map((f) => ({ category: f.category, monthlyCents: f.targetCents })), figures } },
} as unknown as ReportContext;

it("shows 'Yli X €' on the row over its target and nothing on the other", () => {
  const view = render(createElement(section.Component, { ctx }));
  const over = [...view.container.querySelectorAll(".tg-over")];
  expect(over).toHaveLength(1);
  expect((over[0]!.textContent ?? "").replace(/\s/g, " ")).toBe("Yli 125 €");
});

it("explains a target when there are none", () => {
  const empty = { ...ctx, data: { targets: { targets: [] } } } as unknown as ReportContext;
  const view = render(createElement(section.Component, { ctx: empty }));
  expect(view.container.textContent).toContain("Aseta kategorialle kuukausitavoite");
});
