/** Raportit > Tulot ja menot: the twelve months of income and spending as bars, each a link to its rows. */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { CashflowLead, section } from "../src/pages/reports/sections/Months.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";
import { queryClient } from "../src/query-client.ts";
import { stubApi } from "./dom-kit.ts";

const flat = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();

const TODAY = "2026-11-11";
const monthsOf = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(2026, 10 - (n - 1 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });

const MONTHS = monthsOf(12).map((month, i) => ({ month, incomeCents: 400000 + i * 100, spendCents: 300000 + i * 100, netCents: 100000, complete: i > 0 && i < 11 }));
// what the server adds up over the ten complete months of MONTHS: the page prints these and sums nothing
const completeTotals = { months: 10, incomeCents: 4005000, averageIncomeCents: 400500, spendCents: 3005500, netCents: 999500, averageNetCents: 99950 };
const overview = (more: Record<string, unknown> = {}) => ({ months: MONTHS, usualSpendCents: 214900, usualMonths: 10, completeTotals, ...more });
const stripItems = () => [...document.querySelectorAll(".strip-item")].map((li) => [...li.children].map((c) => flat(c.textContent)).join(" "));
// the answer is the dark panel, the income and the spending are the tiles beside it
const leadItems = () => [[...document.querySelector(".q-hero-main")!.children].map((c) => flat(c.textContent)).join(" "), ...stripItems()];

const incomeOf = (complete: (i: number) => boolean) => ({ monthlyCents: 396000, months: MONTHS.map((m, i) => ({ month: m.month, complete: complete(i) })) });
// the page's answer holds `cashflowMonths` for the chosen period: the section asks for nothing of its own
const ctxOf = (cashflowMonths: unknown, income: unknown = incomeOf(() => true)) => ({ meta: { today: TODAY, accounts: [{ id: "acc-1" }], sharedAccounts: [] }, scope: "own", running: "2026-11", data: { income, cashflowMonths } }) as unknown as ReportContext;
const ctx = ctxOf(overview());

/** The answer is cached by its path: each show starts with an empty cache and no earlier view, so it reads its own. */
function fresh() {
  cleanup();
  queryClient.clear();
}

async function show(answer: { overview: unknown }, income?: unknown) {
  fresh();
  const seen = stubApi({});
  const view = render(createElement(section.Component, { ctx: ctxOf(answer.overview, income) }));
  await waitFor(() => expect(view.container.querySelector("svg a")).not.toBeNull());
  expect(seen).toEqual([]);
  return view.container;
}

describe("Tulot ja menot", () => {
  it("is a section of Raportit > Tulot ja menot, named for what it shows", () => {
    expect(section.page).toBe("reports");
    expect(section.title).toBe("Tulot ja menot kuukausittain");
    expect(section.visible?.(ctx)).toBe(true);
    expect(section.visible?.({ ...ctx, meta: { ...ctx.meta, accounts: [] } } as ReportContext)).toBe(false);
  });

  it("draws twelve months, each a link to its rows, the running one to today", async () => {
    const container = await show({ overview: overview() });
    expect(screen.getByRole("region", { name: "Tulot ja menot kuukausittain" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tulot ja menot kuukausittain" })).toBeTruthy();
    const links = [...container.querySelectorAll("svg a")];
    expect(links).toHaveLength(12);
    expect(links[0]!.getAttribute("href")).toBe("#/transactions?from=2025-12-01&to=2025-12-31");
    expect(links[10]!.getAttribute("href")).toBe("#/transactions?from=2026-10-01&to=2026-10-31");
    expect(links[11]!.getAttribute("href")).toBe("#/transactions?from=2026-11-01&to=2026-11-11");
    // the link names the month and its two sums, so a reader who cannot see the bars hears them
    expect(flat(links[11]!.getAttribute("aria-label"))).toMatch(/^Marraskuu 2026.*Tulot 4 011 €.*Menot 3 011 €.*kesken/i);
    // the year stands under the first month and under January
    const years = [...container.querySelectorAll("svg text tspan")].map((s) => s.textContent).filter((s) => /^\d{4}$/.test(s ?? ""));
    expect(years).toEqual(["2025", "2026"]);
  });

  it("marks the running month and one the accounts do not cover from its 1st as not whole, and no other", async () => {
    const container = await show({ overview: overview() });
    const groups = [...container.querySelectorAll(".mb-month")];
    expect(groups.map((g) => g.classList.contains("mb-partial"))).toEqual([true, ...Array(10).fill(false), true]);
    // the two partial months are hatched, the running one says so under its name, and there is no key list
    expect(groups.filter((g) => g.querySelector(".mb-spend-part")?.getAttribute("fill")?.startsWith("url(#")).length).toBe(2);
    expect(container.querySelector(".mb-key")).toBeNull();
    expect(flat(groups[11]!.querySelector("text")?.textContent)).toBe("marraskesken");
  });

  // a month has one look: spending partial or income partial hatches both of its bars
  it("hatches both bars of a month that either report does not count complete", async () => {
    const container = await show({ overview: overview() }, incomeOf((i) => i < 11));
    const [first, ...rest] = [...container.querySelectorAll(".mb-month")];
    // the first month is complete for income but not for spending: both bars hatched
    expect(first!.querySelector(".mb-income")).toBeNull();
    expect(first!.querySelector(".mb-income-part")).not.toBeNull();
    expect(first!.querySelector(".mb-spend-part")).not.toBeNull();
    // the running month is hatched in both bars
    expect(rest.at(-1)!.querySelector(".mb-income-part")).not.toBeNull();
    // a month the spending report counts complete but the income report does not: both hatched too
    const other = await show({ overview: overview() }, incomeOf((i) => i !== 5));
    const sixth = other.querySelectorAll(".mb-month")[5]!;
    expect(sixth.querySelector(".mb-income-part")).not.toBeNull();
    expect(sixth.querySelector(".mb-spend-part")).not.toBeNull();
  });

  it("draws the trend as a line over the recent months with its chips, and nothing without one", async () => {
    const trend = { recentMonths: ["2026-08", "2026-09", "2026-10"], recentAverageCents: 214000, baseMonths: 10, baseAverageCents: 238000, diffCents: -24000 };
    const drawn = await show({ overview: overview({ trend }) });
    expect(drawn.querySelector(".mb-trend")).not.toBeNull();
    expect([...drawn.querySelectorAll(".q-trend .q-chip")].map((c) => flat(c.textContent))).toEqual(["Viimeiset 3 kk 2 140 €/kk", "▼ 240 € vähemmän", "10 kk 2 380 €/kk"]);
    const none = await show({ overview: overview({ trend: null }) });
    expect(none.querySelector(".mb-trend")).toBeNull();
    expect(none.querySelector(".q-trend")).toBeNull();
  });

  it("leaves a complete month solid when the income report does not cover it", async () => {
    const narrow = { months: MONTHS.slice(6).map((m) => ({ month: m.month, complete: true })) };
    const container = await show({ overview: overview() }, narrow);
    const groups = [...container.querySelectorAll(".mb-month")];
    // months 1 to 5 lie outside the income report and are complete for spending: solid
    expect(groups.slice(1, 6).every((g) => g.querySelector(".mb-income") !== null && g.querySelector(".mb-spend-part") === null)).toBe(true);
  });

  it("draws the usual month as a line and names it at the line's end, and leaves both out without one", async () => {
    const usual = await show({ overview: overview() });
    expect(usual.querySelector(".mb-usual")).not.toBeNull();
    expect(flat(usual.querySelector("text.usual-label")?.textContent)).toBe("tavallinen kuukausi 2 149 €");
    const none = await show({ overview: overview({ usualSpendCents: null, usualMonths: 0 }) });
    expect(none.querySelector(".mb-usual")).toBeNull();
    expect(none.querySelector("text.usual-label")).toBeNull();
  });

  it("names the last whole month and its sums in the readout line while nothing is picked", async () => {
    const container = await show({ overview: overview() });
    const readout = flat(container.querySelector(".readout-line")?.textContent);
    expect(readout).toContain("lokakuu 2026");
    expect(readout).toContain("Tulot 4 010 €");
    expect(readout).toContain("Menot 3 010 €");
    expect(readout).not.toContain("tavallisen");
  });

  it("leaves the sentence to the page's lead: the section draws only the bars", async () => {
    const container = await show({ overview: overview({ gap: { gapCents: 123400, creditCents: 50000, savingsCents: 73400, accountsCents: 0 } }) });
    expect(flat(container.textContent)).not.toContain("Menot yli tulojen");
    expect(container.querySelector(".strip")).toBeNull();
  });

  it("is nothing with no month", async () => {
    fresh();
    const view = render(createElement(section.Component, { ctx: ctxOf(overview({ months: [] })) }));
    expect(view.container.innerHTML).toBe("");
  });

  it("draws the months of the chosen period and asks for nothing of its own", async () => {
    const year = Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`, incomeCents: 400000, spendCents: 350000, fromSavingsCents: 0, netCents: 50000, complete: true }));
    const container = await show({ overview: overview({ months: year, completeTotals: { ...completeTotals, months: 12 } }) });
    const links = [...container.querySelectorAll("svg a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(year.map((m) => `#/transactions?from=${m.month}-01&to=${m.month}-${m.month === "2025-02" ? "28" : ["04", "06", "09", "11"].includes(m.month.slice(5)) ? "30" : "31"}`));
  });

  // a card with no purchases in a month leaves the spending report's month partial and the income report's whole
  it("draws a month whole for income and partial for spending hatched in both bars", async () => {
    const container = await show({ overview: overview({ months: MONTHS.map((m, i) => ({ ...m, complete: i > 0 && i < 11 && i !== 5 })) }) }, incomeOf(() => true));
    const sixth = container.querySelectorAll(".mb-month")[5]!;
    expect(sixth.querySelector(".mb-income-part")).not.toBeNull();
    expect(sixth.querySelector(".mb-spend-part")).not.toBeNull();
  });
});

describe("Tulot ja menot: the tiles the page opens with", () => {
  function lead(answer: { overview: unknown }) {
    fresh();
    return render(createElement(CashflowLead, { ctx: ctxOf(answer.overview) })).container;
  }

  function gapShown(gap: Record<string, number>, more: Record<string, unknown> = {}) {
    fresh();
    const view = render(createElement(CashflowLead, { ctx: ctxOf(overview({ gap, ...more })) }));
    return flat([...view.container.querySelectorAll("dt, dd, .strip-note, .strip-item")].map((e) => e.textContent).join(" "));
  }

  it("gives the gap of the complete months as a tile and does not restate it as where the money came from", () => {
    const text = gapShown({ gapCents: 123400, creditCents: 50000, savingsCents: 73400, accountsCents: 0 });
    expect(leadItems()[0]).toBe("Menot yli tulojen 1 234 €");
    expect(text).not.toContain("Rahat tulivat");
    expect(text).not.toContain("Katettu luotolla");
    expect(document.querySelector(".q-hero")!.classList.contains("is-bad")).toBe(true);
  });

  it("leads with the difference of the complete months in the colour of good news when they have no gap, and gives each figure once, with no sentence", () => {
    // the ten complete months of MONTHS
    const container = lead({ overview: overview() });
    expect(container.querySelectorAll("p:not(.kicker):not(.q-hero-fig)")).toHaveLength(0);
    expect(leadItems()).toEqual(["Erotus +9 995 € +1 000 €/kk", "Tulot 40 050 € 4 005 €/kk", "Menot, päättyneet kuukaudet 30 055 €"]);
    expect(container.querySelector(".q-hero")!.classList.contains("is-good")).toBe(true);
    expect([...container.querySelectorAll(".strip-figure")].map((f) => f.className)).toEqual(["strip-figure", "strip-figure"]);
  });

  it("prints the server's totals as they are, whatever the months of the answer hold", () => {
    lead({ overview: overview({ completeTotals: { months: 3, incomeCents: 1234500, averageIncomeCents: 411500, spendCents: 987600, netCents: -50000, averageNetCents: -16667 } }) });
    expect(leadItems().slice(0, 2)).toEqual(["Erotus −500 € −167 €/kk", "Tulot 12 345 € 4 115 €/kk"]);
    expect(document.querySelector(".q-hero")!.classList.contains("is-bad")).toBe(true);
  });

  it("names each month's difference in the bars as the server gave it, and none for a month without one", () => {
    const months = MONTHS.map((m, i) => (i === 0 ? { ...m, netCents: null } : i === 1 ? { ...m, netCents: 123400 } : m));
    const container = lead({ overview: overview({ months }) });
    const label = flat(container.querySelector(".q-net")!.getAttribute("aria-label"));
    expect(label).toContain("+1 234 €");
    expect(container.querySelectorAll(".q-net-col")).toHaveLength(11);
  });

  // each tile opens a panel that names the base: the complete months
  const openedPanel = (tile: number) => {
    fireEvent.click(document.querySelectorAll(".fig-open")[tile]!);
    return screen.getByRole("dialog");
  };

  it("names the complete months as the base of the difference and of the income", () => {
    lead({ overview: overview() });
    expect(openedPanel(0).getAttribute("aria-label")).toBe("Erotus, päättyneet kuukaudet");
    cleanup();
    lead({ overview: overview() });
    expect(openedPanel(1).getAttribute("aria-label")).toBe("Tulot, päättyneet kuukaudet");
  });

  it("names the complete months as the base of the gap and says what the gap holds", () => {
    gapShown({ gapCents: 20000, creditCents: 0, savingsCents: 0, accountsCents: 0 });
    const panel = openedPanel(0);
    expect(panel.getAttribute("aria-label")).toBe("Menot yli tulojen, päättyneet kuukaudet");
    expect(flat(panel.textContent)).toContain("Päättyneiden kuukausien menot ja säästöön siirretty raha");
  });

  it("draws the gap tile in place of the difference, then the income and the spending", () => {
    gapShown({ gapCents: 20000, creditCents: 0, savingsCents: 0, accountsCents: 0 });
    expect(leadItems()).toHaveLength(3);
    expect(leadItems().join(" ")).not.toContain("Erotus");
    expect(leadItems()[1]).toBe("Tulot 40 050 € 4 005 €/kk");
  });

  it("leaves the usual month out of the spending tile when there is none", () => {
    lead({ overview: overview({ usualSpendCents: null, usualMonths: 0, completeTotals: { months: 1, incomeCents: 400100, averageIncomeCents: 400100, spendCents: 300100, netCents: 100000, averageNetCents: 100000 } }) });
    expect(leadItems()).toEqual(["Erotus +1 000 € +1 000 €/kk", "Tulot 4 001 € 4 001 €/kk", "Menot, päättyneet kuukaudet 3 001 €"]);
  });

  it("is nothing when no month is complete", () => {
    const container = lead({ overview: overview({ months: MONTHS.map((m) => ({ ...m, complete: false })), completeTotals: null }) });
    expect(container.innerHTML).toBe("");
  });
});
