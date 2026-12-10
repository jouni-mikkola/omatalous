import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "./fixed-clock.ts";
import { HoldingPanels } from "../src/pages/reports/holdings/HoldingPanels.tsx";
import type { DashboardData, Meta } from "../src/types.ts";

type Answer = DashboardData["holdings"];
const meta = { today: "2026-10-12", accounts: [], bank: { banks: [] } } as unknown as Meta;
const account = (id: string, name: string, balanceCents: number | null, mask: string | null = null): Answer["accounts"][number] => ({
  id, name, type: "checking", bank: null, ownerName: null, balanceCents, balanceAt: balanceCents === null ? null : "2026-10-12", foreign: null, mask,
});
const loan = (over: Partial<Answer["loans"][number]> = {}): Answer["loans"][number] => ({
  id: "l1", name: "Kodin laina", lender: "Esimerkkirahoitus Oy", kind: "mortgage", ownerName: null, leftCents: 12_000_000, monthlyPaymentCents: 100_000, endDate: "2041-03-15", paidPercent: null, source: "typed", maybeTwice: false, paidOff: false, costClass: null, ...over,
});
const answer = (over: Partial<Answer> = {}): Answer => ({ accounts: [], accountsCents: null, typeCents: { checking: null, savings: null, other: null }, accountShares: null, netCents: null, cards: [], cardFlow: null, cardsCents: null, loans: [], loansCents: null, debtCents: 0, knownDebtCents: 0, ...over });
const headings = (markup: string, tag: "h2" | "h3") => [...markup.matchAll(new RegExp(`<${tag}[^>]*>(.*?)</${tag}>`, "g"))].map((m) => m[1]);

describe("HoldingPanels", () => {
  it("leaves the loans to the report Lainat when it lists them, so no loan stands twice on Varat ja velat", () => {
    const h = answer({ accounts: [account("a", "Käyttötili", 100_000)], accountsCents: 100_000, loans: [loan()], loansCents: 12_000_000, debtCents: 12_000_000, netCents: -11_900_000 });
    const panels = (loansListed: boolean) => renderToStaticMarkup(createElement(HoldingPanels, { holdings: h, meta, loansListed, changes: { from: "2026-08-01", byAccount: [] } }));
    expect(headings(panels(true), "h3")).toEqual(["Tilit"]);
    expect(headings(panels(false), "h3")).toEqual(["Tilit", "Lainat"]);
  });
});
