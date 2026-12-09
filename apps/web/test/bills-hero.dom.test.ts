/**
 * Laskut: the hero says what is still to pay and what is paid, tells when the money does not pay the bills before payday
 * and names the next bill; the calendar puts each bill on its day and marks today and the pay.
 */
import type { BillsBeforePayday } from "@banking/core";
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { BillsHero } from "../src/components/bills/BillsHero.tsx";
import { MonthDays } from "../src/components/bills/MonthDays.tsx";
import { bill, calendar, month } from "./bill-calendar-fixture.ts";

afterEach(cleanup);

const TODAY = "2026-12-09";
const rows = [bill({ date: "2026-12-02", payee: "Vesi", cents: 18_000, state: "paid" }), bill({ date: "2026-12-12", payee: "Sähkö", cents: 13_000 }), bill({ date: "2026-12-10", payee: "Palkka", cents: 300_000, kind: "income" })];
const december = month("2026-12", rows, { paidCents: 18_000, billsCents: 13_000, wholeBillsCents: 31_000 });
const before = (over: Partial<BillsBeforePayday> = {}): BillsBeforePayday => ({
  payday: "2026-12-20",
  moneyCents: 5_000,
  bills: [{ date: "2026-12-12", name: "Sähkö", cents: 13_000, coveredCents: 5_000, missingCents: 8_000, state: "split" }],
  billsCents: 13_000,
  savingCents: 0,
  coveredCents: 5_000,
  missingCents: 8_000,
  leftOverCount: 1,
  ...over,
});
const plain = (text: string | null) => (text ?? "").replace(/[  ]/g, " ");
const hero = (b: BillsBeforePayday | null) => render(createElement(BillsHero, { calendar: calendar([december]), month: december, before: b, today: TODAY, action: null }));

describe("Laskut: the hero", () => {
  it("leads with what is still to pay, the paid sum, the next bill and the bills the money leaves over", () => {
    const { container } = hero(before());
    expect(plain(container.querySelector(".bills-hero-fig")!.textContent)).toContain("130 €");
    expect(plain(container.querySelector(".bills-hero-stats")!.textContent)).toContain("180 €");
    expect(container.querySelector(".bills-hero-next-name")!.textContent).toBe("Sähkö");
    expect(container.querySelector(".bills-hero-paid")).toBeTruthy();
    expect(plain(container.querySelector(".bills-hero-cover")!.textContent)).toContain("1 lasku jää maksamatta");
    expect(plain(container.textContent)).toContain("Katettu 50 €, puuttuu 80 €");
  });

  it("draws the bar with a paid sum of 0 € and tells 0 € before payday when nothing falls due before it", () => {
    const none = month("2026-12", rows, { paidCents: 0, billsCents: 13_000, wholeBillsCents: 13_000 });
    const { container } = render(createElement(BillsHero, { calendar: calendar([none]), month: none, before: before({ bills: [], billsCents: 0 }), today: TODAY, action: null }));
    expect(container.querySelector(".bills-hero-bar")).toBeTruthy();
    const stats = plain(container.querySelector(".bills-hero-stats")!.textContent);
    expect(stats).toContain("Maksettu0 €");
    expect(stats).toContain("Ennen palkkaa 20.12.0 €");
  });

  it("does not name a bill paid from a card as the next bill", () => {
    const card = month("2026-12", [bill({ date: "2026-12-10", payee: "Kortti", cents: 900, onCard: true }), bill({ date: "2026-12-12", payee: "Sähkö", cents: 13_000 })], { billsCents: 13_000, wholeBillsCents: 13_000 });
    const { container } = render(createElement(BillsHero, { calendar: calendar([card]), month: card, before: null, today: TODAY, action: null }));
    expect(container.querySelector(".bills-hero-next-name")!.textContent).toBe("Sähkö");
  });

  it("asks for a balance when there is none", () => {
    hero(before({ moneyCents: null, coveredCents: null, missingCents: null, leftOverCount: null }));
    expect(screen.getByText("Lisää saldo, niin näet, mitkä laskut rahat kattavat").getAttribute("href")).toBe("#/settings/banks");
  });
});

describe("Laskut: the calendar of the month", () => {
  it("puts a bill on its day and marks today and the pay", () => {
    const { container } = render(createElement(MonthDays, { month: december, today: TODAY, before: before() }));
    const days = [...container.querySelectorAll("li.mday")];
    expect(days).toHaveLength(31);
    expect(days[8]!.classList.contains("is-today")).toBe(true);
    expect(days[9]!.classList.contains("is-pay")).toBe(true);
    expect(days[11]!.querySelector(".mbill-name")!.textContent).toBe("Sähkö");
    expect(days[11]!.querySelector(".mbill")!.classList.contains("is-short")).toBe(true);
    expect(days[1]!.querySelector(".mbill")!.classList.contains("is-paid")).toBe(true);
    // the state is text too, not the colour alone; a day with nothing on it is hidden from screen readers
    expect(days[1]!.querySelector(".mbill .sr-only")!.textContent).toBe("Maksettu ");
    expect(days[11]!.querySelector(".mbill .sr-only")!.textContent).toBe("Ei katettu ");
    expect(days[3]!.getAttribute("aria-hidden")).toBe("true");
    expect(days[11]!.getAttribute("aria-hidden")).toBeNull();
  });

  it("shows the month's own figures, three bills a day with the rest behind a +N, and leaves out what no sum counts", () => {
    const day = (payee: string, over = {}) => bill({ date: "2026-12-15", payee, cents: 1_000, ...over });
    const busy = month("2026-12", [day("A"), day("B"), day("C"), day("D"), day("E"), day("Kortti", { onCard: true }), day("Säästö", { kind: "saving" })], { paidCents: 2_000, billsCents: 13_000, incomeCents: 300_000, afterCents: 250_000 });
    const { container } = render(createElement(MonthDays, { month: busy, today: TODAY, before: null }));
    const stats = plain(container.querySelector(".mdays-stats")!.textContent);
    expect(stats).toContain("Maksettu20 €");
    expect(stats).toContain("Maksamatta130 €");
    expect(stats).toContain("Tulot3 000 €");
    expect(stats).toContain("Laskujen jälkeen2 500 €");
    const names = [...container.querySelectorAll(".mbill-name")].map((n) => n.textContent);
    expect(names).toEqual(["A", "B", "C", "D", "E"]);
    expect(container.querySelectorAll(".mbill-extra")).toHaveLength(2);
    expect(container.querySelector(".mbill-more-btn")!.textContent).toBe("+2");
  });
});
