/** The sentence each Raportit page opens with. Made-up figures only. */
import { fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import "./fixed-clock.ts";
import { page as spending } from "../src/pages/reports/pages/Spending.tsx";
import { BalancesHero } from "../src/pages/reports/holdings/BalancesHero.tsx";
import { DebtFree } from "../src/pages/DebtFree.tsx";
import type { ReportContext } from "../src/pages/reports/types.ts";

const flat = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();
const lead = (Lead: (props: { ctx: ReportContext }) => unknown, data: Record<string, unknown>) =>
  flat(renderToStaticMarkup(createElement(Lead as never, { ctx: { data, range: { from: "2026-09-01", to: "2026-11-11" }, meta: { today: "2026-11-11", accounts: [], sharedAccounts: [] } } as unknown as ReportContext })).replace(/<[^>]*>/g, " "));

describe("Menot kategorioittain: the tiles", () => {
  const categories = (more: Record<string, unknown>) => ({ categories: { totalCents: 250_000, debtPaidCents: 0, creditDrawnCents: 0, ...more } });
  const say = (more: Record<string, unknown>) => lead(spending.Lead!, categories(more));

  it("shows the spending, adding the debt paid and the credit drawn when there are any", () => {
    expect(say({})).toBe("Kaikki menot 2 500 €");
    expect(say({ debtPaidCents: 80_000 })).toBe("Kaikki menot 2 500 € josta velanhoitoa 800 €");
    expect(say({ creditDrawnCents: 50_000 })).toBe("Kaikki menot 2 500 € Uutta luottoa 500 €");
    expect(say({ debtPaidCents: 80_000, creditDrawnCents: 50_000 })).toBe("Kaikki menot 2 500 € josta velanhoitoa 800 € Uutta luottoa 500 €");
  });

  it("puts the fees in a row when there were any, of any size", () => {
    expect(say({ feesCents: 0 })).toBe("Kaikki menot 2 500 €");
    expect(say({ feesCents: 7_00 })).toBe("Kaikki menot 2 500 € Pankkikulut ja muistutusmaksut 7 €");
    expect(say({ feesCents: 30_000 })).toBe("Kaikki menot 2 500 € Pankkikulut ja muistutusmaksut 300 €");
  });

  it("shows nothing when nothing was spent", () => {
    expect(say({ totalCents: 0 })).toBe("");
  });

  describe("the window of complete months", () => {
    const window = (more: Record<string, unknown>) => ({ spendingMonths: { window: { months: Array.from({ length: 11 }, (_, i) => `2026-${i}`), fallback: false, left: [], runningCents: null, from: "2025-12-01", to: "2026-11-30", ...more } } });
    const withWindow = (more: Record<string, unknown>) => lead(spending.Lead!, { ...categories({}), ...window(more) });

    it("names the months left out once, and the running month as its own figure", () => {
      expect(withWindow({ left: [{ month: "2026-09", running: false }] })).toBe("Kaikki menot, päättyneet kuukaudet 2 500 € 11 päättynyttä kuukautta, ei mukana syyskuu 2026 (puuttuvia rivejä)");
      expect(withWindow({ left: [{ month: "2026-09", running: false }, { month: "2026-12", running: true }], runningCents: 123_400 })).toBe(
        "Kaikki menot, päättyneet kuukaudet 2 500 € joulukuu 2026, kesken 1 234 € 11 päättynyttä kuukautta, ei mukana syyskuu 2026 (puuttuvia rivejä), joulukuu 2026 (kesken)",
      );
    });

    it("says nothing of a window when the period has no complete month and every row counts", () => {
      expect(withWindow({ months: [], fallback: true })).toBe("Kaikki menot 2 500 €");
    });
  });
});

describe("Varat ja velat: the debt-free head", () => {
  const held = { accounts: [{}], holdings: { accountsCents: 120_000, debtCents: 30_000 } };
  const head = (balances: Record<string, unknown>, loans: Record<string, unknown>) =>
    flat(renderToStaticMarkup(createElement(DebtFree as never, { ctx: { data: { balances, loans: { planSteps: [], ...loans } }, meta: { today: "2026-11-11" } } } as never)).replace(/<[^>]*>/g, " "));

  it("shows nothing while a debt lacks its balance: Lainat asks for it", () => {
    const lacking = { ...held, holdings: { ...held.holdings, unsavedLoans: { count: 2, rows: [{ debtId: "a" }] } } };
    expect(head(lacking, { plan: null, loans: [] })).toBe("");
  });

  it("tells the plan's debt-free month, and nothing without a plan", () => {
    const plan = { debtFreeDate: "2038-05-15", baseDebtFreeDate: "2038-05-15", debts: [{ id: "l1", order: 1, endDate: "2038-05-15", baseEndDate: "2038-05-15" }] };
    expect(head(held, { plan, loans: [{ id: "l1", name: "Asuntolaina", balance: { cents: 9_000_000 } }] })).toContain("Velaton 5/2038");
    expect(head(held, { plan: null, loans: [] })).toBe("");
  });

  it("shows the slider only with steps, and a step moves the month, strikes the old one and tells the saving", () => {
    const debt = (endDate: string) => ({ id: "l1", order: 1, endDate, baseEndDate: "2038-05-15" });
    const plan = { debtFreeDate: "2038-05-15", baseDebtFreeDate: "2038-05-15", debts: [debt("2038-05-15")] };
    const loans = [{ id: "l1", name: "Asuntolaina", balance: { cents: 9_000_000 } }];
    expect(head(held, { plan, loans })).not.toContain("/ kk");
    const steps = [
      { extraCents: 5_000, savedMoreCents: 120_000, plan: { ...plan, debtFreeDate: "2036-01-15", debts: [debt("2036-01-15")] } },
      { extraCents: 10_000, savedMoreCents: 200_000, plan: { ...plan, debtFreeDate: "2034-03-15", debts: [debt("2034-03-15")] } },
      { extraCents: 15_000, savedMoreCents: 10_000, plan },
    ];
    const view = render(createElement(DebtFree as never, { ctx: { data: { balances: held, loans: { plan, loans, planSteps: steps } }, meta: { today: "2026-11-11" } } } as never));
    const slider = view.getByRole("slider") as HTMLInputElement;
    expect(slider.max).toBe("3");
    expect(flat(view.container.textContent)).toContain("+0 € / kk");
    fireEvent.change(slider, { target: { value: "2" } });
    expect(view.container.querySelector("del")?.textContent).toBe("5/2038");
    expect(view.container.querySelector(".debt-hero")?.textContent).toBe("5/20383/2034");
    expect(flat(view.container.textContent)).toContain("+100 € / kk");
    expect(flat(view.container.textContent)).toContain("Korkoja säästyy 2 000 €");
    // a step that leaves the month as it is strikes nothing
    fireEvent.change(slider, { target: { value: "3" } });
    expect(view.container.querySelector("del")).toBeNull();
    expect(view.container.querySelector(".debt-hero")?.textContent).toBe("5/2038");
    fireEvent.change(slider, { target: { value: "0" } });
    expect(view.container.querySelector("del")).toBeNull();
    view.unmount();
  });

  it("names each lane by its loan, in the plan's order", () => {
    const debt = (id: string, order: number) => ({ id, order, endDate: "2038-05-15", baseEndDate: "2038-05-15" });
    const plan = { debtFreeDate: "2038-05-15", baseDebtFreeDate: "2038-05-15", debts: [debt("l2", 1), debt("l1", 2)] };
    const loans = [{ id: "l1", name: "Asuntolaina", balance: { cents: 9_000_000 } }, { id: "l2", name: "Autolaina", balance: { cents: 500_000 } }];
    const text = head(held, { plan, loans });
    expect(text).not.toContain("l1");
    expect(text.indexOf("Autolaina")).toBeGreaterThan(-1);
    expect(text.indexOf("Autolaina")).toBeLessThan(text.indexOf("Asuntolaina"));
  });
});

describe("Varat ja velat: the head", () => {
  const typeCents = { checking: 120_000, savings: null, other: null };
  const held = { accounts: [], accountsCents: 120_000, typeCents, debtCents: 0, knownDebtCents: 0, loans: [], netCents: 120_000 };
  const owing = { accounts: [], accountsCents: 120_000, typeCents, debtCents: 30_000, knownDebtCents: 30_000, loans: [], netCents: 90_000 };
  const line = { from: "2026-11-01", cents: [] };
  const answer = (holdings: Record<string, unknown>, more: Record<string, unknown> = {}) => ({ accounts: [{}], daily: line, netWorth: line, change: null, netChange: null, bufferMonths: null, holdings, ...more });
  const markup = (holdings: Record<string, unknown>, more: Record<string, unknown> = {}, accounts: object[] = []) =>
    renderToStaticMarkup(createElement(BalancesHero as never, { ctx: { data: { balances: answer(holdings, more) }, meta: { today: "2026-11-11", accounts, sharedAccounts: [] } } } as never));
  // the tags become spaces so the head reads label, figure
  const say = (holdings: Record<string, unknown>, more: Record<string, unknown> = {}) => flat(markup(holdings, more).replace(/<[^>]*>/g, " "));

  it("leads with what is left after the debts, and then the accounts and the debts under the names the groups below have", () => {
    expect(say(held)).toBe("Tilien saldo 1 200 €");
    expect(say(owing)).toBe("Varat velkojen jälkeen 900 € Tilien saldo 1 200 € Velat yhteensä 300 €");
  });

  it("shows the savings accounts' sum beside the total when other accounts make the total more, and never as a second total", () => {
    const split = { ...owing, accounts: [{ type: "checking" }, { type: "savings" }], typeCents: { checking: 70_000, savings: 50_000, other: null } };
    expect(say(split)).toBe("Varat velkojen jälkeen 900 € Tilien saldo 1 200 € Säästössä 500 € Velat yhteensä 300 €");
    expect(say({ ...split, accounts: [{ type: "savings" }] })).not.toContain("Säästössä");
  });

  it("while the amount of a debt is missing tells the known debts with the count of those without a balance, and no net figure and no 'not known' figure", () => {
    const open = { ...owing, netCents: null, unsavedLoans: { count: 1, rows: [{ debtId: "proposal:a" }] } };
    expect(say(open)).toBe("Tilien saldo 1 200 € Tiedossa olevat velat 300 € +1 ilman saldoa");
    // a debt the rows show lacks its balance: the ask under the tiles is the one link to the list, so the count is no link
    expect(markup(open)).not.toContain("href=");
    // a debt answered "En tiedä" is asked no more; a lender's few payments never were asked and count
    const asked = { ...owing, netCents: null, unsavedLoans: { count: 1, rows: [{ debtId: "proposal:a", asked: true }] }, unsavedFewPayments: 1 };
    expect(say(asked)).toBe("Tilien saldo 1 200 € Tiedossa olevat velat 300 € +2 ilman saldoa");
    expect(markup(asked)).not.toContain("href=");
    // no known amount at all: the known part is 0 and the count is still told
    expect(say({ ...held, netCents: null, unsavedFewPayments: 1 })).toBe("Tilien saldo 1 200 € Tiedossa olevat velat 0 € +1 ilman saldoa");
    // a saved loan whose balance is not known on the day leaves the total unknown and counts as one without a balance
    const saved = { ...held, debtCents: null, netCents: null, loans: [{ leftCents: null, paidOff: false }] };
    expect(say(saved)).toBe("Tilien saldo 1 200 € Tiedossa olevat velat 0 € +1 ilman saldoa");
    // no ask is made under the tiles for it, so the count links to the debts of Lainat
    expect(markup(saved)).toContain('href="#/balances#lainat"');
    expect(say(open)).not.toContain("Ei tiedossa");
  });

  it("tells the buffer only when there is one, and leaves the part of a traced account to its row", () => {
    expect(say(held, { bufferMonths: 1.4 })).toMatch(/Puskuri\s*1\s*,4 kk/);
    // a buffer below zero is no length of time
    expect(say(held, { bufferMonths: -0.3 })).not.toContain("Puskuri");
    expect(say(held, { bufferMonths: null })).not.toContain("Puskuri");
    const joint = { ...held, accounts: [{ id: "a1", name: "Yhteistili", part: { from: 1, to: 2, of: 2 } }] };
    expect(flat(markup(joint, {}, [{ id: "a1", traced: true }]).replace(/<[^>]*>/g, " "))).not.toContain("Yhteistili");
  });

  it("puts the change beside the net figure with the day it is counted from, and the other way round for a fall", () => {
    const text = (netChange: object) => flat(markup(owing, { netChange }).replace(/<[^>]*>/g, " "));
    expect(text({ from: "2026-10-12", cents: 25_500 })).toContain("▲ +255 € 12.10. jälkeen");
    expect(text({ from: "2026-10-12", cents: -25_500 })).toContain("▼ −255 € 12.10. jälkeen");
  });

  it("shows a change of nothing as plain zero, and no change for a range that ends before today or when the net is not known", () => {
    const netChange = { from: "2026-10-12", cents: 0 };
    expect(flat(markup(owing, { netChange }).replace(/<[^>]*>/g, " "))).toContain("0 € 12.10. jälkeen");
    expect(markup(owing, { netChange })).not.toMatch(/▲|▼|bal-chip good|bal-chip bad/);
    const spanned = renderToStaticMarkup(createElement(BalancesHero as never, { ctx: { spanned: true, data: { balances: answer(owing, { netChange: { from: "2026-10-12", cents: 25_500 } }) }, meta: { today: "2026-11-11", accounts: [], sharedAccounts: [] } } } as never));
    expect(spanned).not.toContain("bal-chip");
    expect(markup(held, { change: { from: "2026-10-12", cents: 25_500 } })).not.toContain("bal-chip");
  });

  it("says nothing without an account or a known balance", () => {
    expect(say(held, { accounts: [] })).toBe("");
    expect(say({ ...held, accountsCents: null })).toBe("");
  });
});
