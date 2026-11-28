/**
 * Saldo päivä päivältä on Yhteenveto (BalanceDays, BalanceSteps): core's walk of the lowest balance drawn as it is, its
 * lowest corner ringed with its sum, the payday a rule, the day read out with its range and steps, and the payments and
 * pays folded under it as a table. The web adds up nothing.
 */
import { cleanup, fireEvent, render } from "@testing-library/react";
import { createElement } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { balanceScale, type KnownLowPoint, type PastPeriods } from "../src/charts/forms/BalanceSteps.tsx";
import { BalanceDays } from "../src/components/home/BalanceDays.tsx";

// a range of this year has no year, so the clock stands in the year of the dates of the tests
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
});
afterAll(() => vi.useRealTimers());

const flat = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ").replace(/\s+/g, " ").trim();
const corner = (date: string, cents: number, lowCents = cents, highCents = cents) => ({ date, cents, lowCents, highCents });

// today 10.12. with 200 € of card debt, the rent on 13.12. takes the balance to its lowest, the pay lands on 14.12.
// The spending between the days is rows of its own, and on 14.12. a card's purchases of 30 € besides 20 €.
const walk: KnownLowPoint = {
  known: true,
  date: "2026-12-13",
  cents: 30_000,
  lowCents: 12_000,
  highCents: 48_000,
  days: 5,
  line: [
    corner("2026-12-10", 120_000),
    corner("2026-12-11", 110_000, 105_000, 115_000),
    corner("2026-12-12", 100_000, 90_000, 110_000),
    corner("2026-12-13", 90_000, 72_000, 108_000),
    corner("2026-12-13", 30_000, 12_000, 48_000),
    corner("2026-12-14", 25_000, 5_000, 45_000),
    corner("2026-12-14", 225_000, 205_000, 245_000),
  ],
  steps: [
    { date: "2026-12-13", payee: "Vuokra", cents: -60_000, estimate: false, afterCents: 30_000, rowAfterCents: 30_000 },
    { date: "2026-12-14", payee: "Palkka", cents: 200_000, estimate: true, afterCents: 225_000, rowAfterCents: 225_000 },
  ],
  startCents: 120_000,
  cardDebtCents: 0,
  spending: [
    { date: "2026-12-13", since: "2026-12-10", until: "2026-12-12", kind: "everyday", cents: -30_000, afterCents: 90_000 },
    { date: "2026-12-14", since: "2026-12-13", until: "2026-12-13", kind: "everyday", cents: -2_000, afterCents: 28_000 },
    { date: "2026-12-14", since: "2026-12-13", until: "2026-12-13", kind: "cards", cents: -3_000, afterCents: 25_000 },
  ],
};

const view = (payday: string | null = "2026-12-14", past: PastPeriods | null = null) => render(createElement(BalanceDays, { low: walk, payday, past })).container;

// three past periods of core's, each by days before its payday: the first stayed above zero, the other two did not
const period = (payday: string, cents: number[]) => ({ payday, enough: cents.every((c) => c >= 0), points: cents.map((c, i) => ({ daysBefore: cents.length - i, cents: c })) });
const history: PastPeriods = { periods: [period("2026-11-14", [90_000, 60_000, 20_000]), period("2026-10-14", [50_000, -10_000, -20_000]), period("2026-09-14", [70_000, 10_000, -5_000])], enoughCount: 1 };
const cells = (tr: Element) => [...tr.children].map((c) => flat(c.textContent));

afterEach(cleanup);

describe("BalanceDays", () => {
  it("rings the lowest corner with core's day and sum and names the picture by them", () => {
    const c = view();
    expect(c.querySelectorAll(".qc-low")).toHaveLength(1);
    expect(flat(c.querySelector(".qc-note")?.textContent)).toBe("alimmillaan 13.12. 300 €");
    expect(flat(c.querySelector('[role="img"]')?.getAttribute("aria-label"))).toBe("Tilien saldo päivittäin 10.12.–14.12. Alimmillaan 13.12., arviolta 300 €.");
  });

  it("reads out nothing until a day is picked, then the lowest day on focus: its balance, its range and its payments", () => {
    const c = view();
    expect(c.querySelector(".readout-title")).toBeNull();
    fireEvent.focus(c.querySelector(".hit")!);
    expect(flat(c.querySelector(".readout-title")?.textContent)).toBe("13.12.");
    expect([...c.querySelectorAll(".readout-part")].map((p) => flat(p.textContent))).toEqual(["Saldo 300 €", "tavallisesti 120–480 €", "Vuokra −600 €"]);
  });

  it("names only the biggest payments on a phone, the payday and the lowest sum besides", () => {
    const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 390 });
    try {
      const more: KnownLowPoint = {
        ...walk,
        steps: [
          { date: "2026-12-11", payee: "Sähkö", cents: -5_000, estimate: false, afterCents: 105_000, rowAfterCents: 105_000 },
          { date: "2026-12-12", payee: "Netti", cents: -3_000, estimate: false, afterCents: 97_000, rowAfterCents: 97_000 },
          ...walk.steps,
        ],
      };
      const c = render(createElement(BalanceDays, { low: more, payday: "2026-12-14", past: null })).container;
      expect(c.querySelectorAll(".kit-event-rule")).toHaveLength(1);
      expect(c.querySelectorAll(".bs-bill")).toHaveLength(3);
      // at most the two biggest are named; a name with no free place beside its dot is dropped
      const named = c.querySelectorAll(".bs-bill-name").length;
      expect(named).toBeGreaterThan(0);
      expect(named).toBeLessThanOrEqual(2);
    } finally {
      if (measured) Object.defineProperty(HTMLElement.prototype, "clientWidth", measured);
      else delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
    }
  });

  it("names a card's debt taken off today as the card debt, a row of its own", () => {
    const debt = { date: "2026-12-10", payee: "Testikortti", cents: -20_000, estimate: false, cardDebt: true as const, afterCents: 100_000, rowAfterCents: 100_000 };
    const c = render(createElement(BalanceDays, { low: { ...walk, startCents: 120_000, cardDebtCents: 20_000, steps: [debt, ...walk.steps] }, payday: "2026-12-14", past: null })).container;
    expect(cells(c.querySelector("tbody tr")!)).toEqual(["10.12.", "Korttivelka, Testikortti", "−200,00 €", "1 000,00 €"]);
  });

  it("draws each payment as a dot with its name and sum and the payday as a rule only inside the days", () => {
    const c = view();
    expect(c.querySelectorAll(".kit-event-rule")).toHaveLength(1);
    expect(c.querySelector(".qc-end-sub")).toBeNull();
    expect(c.querySelectorAll(".bs-bill")).toHaveLength(1);
    expect([...c.querySelectorAll(".bs-bill-name")].map((e) => flat(e.textContent))).toEqual(["Vuokra 600 €"]);
    expect(c.querySelector(".bs-break")).toBeNull();
    expect(view("2027-01-23").querySelector(".kit-event-rule")).toBeNull();
  });

  it("draws the payment that takes the balance below zero as the larger red dot", () => {
    const short: KnownLowPoint = {
      ...walk,
      cents: -30_000,
      line: walk.line.map((c) => (c.date === "2026-12-13" && c.cents === 30_000 ? { ...c, cents: -30_000, lowCents: -48_000, highCents: -12_000 } : c)),
      steps: [{ ...walk.steps[0]!, rowAfterCents: -30_000, afterCents: -30_000 }, ...walk.steps.slice(1)],
    };
    const c = render(createElement(BalanceDays, { low: short, payday: "2026-12-14", past: null })).container;
    expect(c.querySelectorAll(".bs-bill")).toHaveLength(1);
    expect(c.querySelectorAll(".bs-break")).toHaveLength(1);
  });

  it("lays the past pay periods behind the line and counts those the money held out in, and draws nothing without them", () => {
    const c = view("2026-12-14", history);
    // only the days from today on are drawn: the three days before a payday of 14.12. start on 11.12.
    expect(c.querySelectorAll(".bs-ghost")).toHaveLength(3);
    expect(flat(c.querySelector(".bs-ghost-count")?.textContent)).toBe("Rahat riittivät 1 palkkakautena 3 edellisestä");
    expect(c.querySelectorAll(".qc-now")).toHaveLength(1);
    const bare = view();
    expect(bare.querySelector(".bs-ghost")).toBeNull();
    expect(bare.querySelector(".bs-ghost-count")).toBeNull();
  });

  it("folds the payments, pays and spending under the picture, each balance the one before plus the row's sum", () => {
    const c = view();
    expect(flat(c.querySelector(".chart-fold-title")?.textContent)).toBe("Maksut taulukkona");
    expect(c.querySelector(".chart-fold-count")).toBeNull();
    expect([...c.querySelectorAll("tbody tr")].map(cells)).toEqual([
      ["10.12.", "Arvioitu kulutus 10.–12.12.", "−300,00 €", "900,00 €"],
      ["13.12.", "Vuokra", "−600,00 €", "300,00 €"],
      ["13.12.", "Arvioitu kulutus 13.12.", "−20,00 €", "280,00 €"],
      ["13.12.", "Korttiostot, arvio", "−30,00 €", "250,00 €"],
      ["14.12.", "Palkka, arvio", "2 000,00 €", "2 250,00 €"],
    ]);
  });

  it("offers the trial under the picture: a bill picked on the picture with its days, the daily spending, Palauta only while a trial is drawn, and the table of the real walk gone with it", () => {
    const onChoice = vi.fn();
    const levers = { payday: "2026-12-14", bills: [{ step: 0, payee: "Vuokra", cents: 60_000, date: "2026-12-13" }], breaking: null, usualEuros: 60 };
    const none = { bill: null, to: null, dailyEuros: null };
    const tryOut = { levers, choice: none, onChoice, trial: null, said: "", panelId: "levers" };
    const c = render(createElement(BalanceDays, { low: walk, payday: "2026-12-14", past: null, tryOut })).container;
    // no bill is named until one is picked on the picture, as none breaks the line
    expect(c.querySelector(".home-trial-move")).toBeNull();
    expect(flat(c.querySelector(".home-trial-daily .home-trial-value")?.textContent)).toBe("60 € päivässä");
    expect(c.querySelector(".home-trial .btn")).toBeNull();
    fireEvent.click(c.querySelector(".bs-pick")!);
    expect(onChoice).toHaveBeenCalledWith({ bill: 0, to: null, dailyEuros: null });
    cleanup();
    const picked = { ...tryOut, choice: { ...none, bill: 0 } };
    const named = render(createElement(BalanceDays, { low: walk, payday: "2026-12-14", past: null, tryOut: picked })).container;
    expect(flat(named.querySelector(".home-trial-move")?.getAttribute("aria-label"))).toBe("Lasku Vuokra, 600 €");
    expect(flat(named.querySelector(".home-trial-move output")?.textContent)).toBe("13.12.");
    expect(named.querySelector(".bs-picked")).not.toBeNull();
    fireEvent.click([...named.querySelectorAll(".home-trial-move .btn")].find((b) => flat(b.textContent) === "Palkkapäivän jälkeen")!);
    expect(onChoice).toHaveBeenCalledWith({ bill: 0, to: "2026-12-15", dailyEuros: null });
    fireEvent.click([...named.querySelectorAll(".home-trial-move .btn")].find((b) => flat(b.textContent) === "Myöhemmin")!);
    expect(onChoice).toHaveBeenLastCalledWith({ bill: 0, to: "2026-12-15", dailyEuros: null });
    cleanup();
    const moved = { ...walk, line: walk.line.filter((p) => p.date !== "2026-12-13" || p.cents !== 30_000), steps: [walk.steps[1]!] };
    const trial = { ...moved, leftOnPaydayCents: 225_000, ends: null };
    const on = render(createElement(BalanceDays, { low: walk, payday: "2026-12-14", past: null, tryOut: { ...tryOut, choice: { bill: 0, to: "2026-12-15", dailyEuros: null }, trial } })).container;
    expect(flat(on.querySelector(".home-trial-move output")?.textContent)).toBe("Palkkapäivän jälkeen");
    expect(on.querySelectorAll(".home-trial-move .btn")).toHaveLength(2);
    expect(flat(on.querySelector(".home-trial > .btn")?.textContent)).toBe("Palauta");
    expect(on.querySelector(".chart-fold")).toBeNull();
    expect(on.querySelectorAll(".bs-bill")).toHaveLength(0);
  });
});

describe("balanceScale", () => {
  it("starts under the lowest balance and not at zero, and keeps zero when the walk goes below it", () => {
    const high = balanceScale([800_000, 760_000, 900_000], [100, 0], 4);
    expect(high.domain[0]).toBeGreaterThan(0);
    expect(high.domain[0]).toBeLessThan(760_000);
    const short = balanceScale([20_000, -5_000], [100, 0], 4);
    expect(short.domain[0]).toBeLessThan(-5_000);
    expect(short.domain[1]).toBeGreaterThanOrEqual(20_000);
    const flat = balanceScale([800_000, 800_000], [100, 0], 4);
    expect(flat.domain[0]).toBeLessThan(800_000);
    expect(flat.domain[1]).toBeGreaterThan(800_000);
    expect(new Set(flat.ticks.map((x) => Math.round(x / 100))).size).toBe(flat.ticks.length);
    const below = balanceScale([-20_000, -50_000], [100, 0], 4);
    expect(below.domain[1]).toBeGreaterThanOrEqual(0);
  });
});
