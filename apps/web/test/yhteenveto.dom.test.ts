/** Yhteenveto's sum left to the payday: its parts as rows and the line that tells it. */
import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { RunwayParts } from "../src/components/home/RunwayParts.tsx";
import { Payday } from "../src/components/home/Payday.tsx";
import type { DashboardData } from "../src/types.ts";

const flat = (s: string | null | undefined) => (s ?? "").replace(/[  ]/g, " ");

describe("Yhteenveto's sum left to the payday", () => {
  describe("with the everyday spending expected", () => {
    type Runway = Extract<NonNullable<DashboardData["home"]["runway"]>["leftOnPayday"], { known: true }>;
    const runway = (over: Partial<Runway> = {}): Runway => ({ known: true, from: "2026-11-11", payday: { date: "2026-11-25", name: "Työnantaja" }, days: 14, balanceCents: 500000, freeCents: 310046, everydayCents: 38900, billedCents: 0, laterCents: 0, leftCents: 271146, lowCents: 250000, highCents: 290000, months: 6, parts: { balanceCents: 500000, bills: { cents: -189954, count: 1 }, saving: { cents: 0, count: 0 }, cardBills: { cents: 0, count: 0 }, spending: { cents: -38900, lowCents: -45000, highCents: -30000 }, laterCards: { cents: 0, count: 0 }, pacedCards: { cents: 0, count: 0 } }, ...over });

    /** The rows of the parts. */
    const ledgerOf = (r: Runway) => {
      const container = render(createElement(RunwayParts, { runway: r, date: "25.11." })).container;
      expect(container.querySelector("button.fig-open"), "the parts are open as rows, behind no cue").toBeNull();
      return {
        container,
        figure: flat(container.querySelector("[data-tile=left] .fig")?.textContent),
        order: [...container.querySelectorAll(".home-rows > div")].map((row) => row.getAttribute("data-row")),
        rows: [...container.querySelectorAll(".home-rows > div:not([data-row=left])")].map((row) => [row.getAttribute("data-row"), flat(row.querySelector("dd")?.textContent)]),
      };
    };
    /** "−1 500,00 €" as cents, for the check that the rows reconcile with the figure. */
    const centsOf = (text: string) => Math.round(Number(text.replace(/[^\d,−-]/g, "").replace("−", "-").replace(",", ".")) * 100);

    it("leaves the bills row with no link: Tulossa's link is the one to the table of Laskut", () => {
      expect(ledgerOf(runway()).container.querySelector("[data-row=bills] a")).toBeNull();
    });

    it("tells the parts to the cent as open rows, the sum left as the last, a card row only when a card bill is there, and they add up to the figure", () => {
      // 5 000 on the accounts less 1 500 of bills, 320,50 of card bills and 389,50 of expected spending is 2 790 left
      const parts = { balanceCents: 500000, bills: { cents: -150000, count: 3 }, saving: { cents: 0, count: 0 }, cardBills: { cents: -32050, count: 2 }, spending: { cents: -38950, lowCents: -45000, highCents: -30000 }, laterCards: { cents: 0, count: 0 }, pacedCards: { cents: 0, count: 0 } };
      const { figure, rows, order, container } = ledgerOf(runway({ leftCents: 279000, parts }));
      expect(rows).toEqual([["balance", "5 000,00 €"], ["bills", "−1 500,00 €"], ["cards", "−320,50 €"], ["spending", "−389,50 €"]]);
      expect(rows.reduce((sum, [, shown]) => sum + centsOf(shown!), 0)).toBe(279000);
      expect(figure).toBe("2 790,00 €");
      expect(order).toEqual(["balance", "bills", "cards", "spending", "left"]);
      expect(container.querySelector("details")).toBeNull();
      // a card row has none without a card bill; the bills row tells how many
      expect(flat(container.querySelector("[data-row=bills] dt")?.textContent)).toBe("Muut laskut ennen palkkapäivää 3 laskua");
      expect(flat(container.querySelector("[data-row=cards] dt")?.textContent)).toBe("Korttilaskut ennen palkkapäivää 2 laskua");
      const plain = ledgerOf(runway());
      expect(plain.rows.map((r) => r[0])).toEqual(["balance", "bills", "spending"]);
      expect(flat(plain.container.querySelector("[data-row=bills] dt")?.textContent)).toBe("Laskut ennen palkkapäivää 1 lasku");
      // a card bill of 0 (a card paid at its own pace) is no row, and the bills row is the plain one
      const paced = ledgerOf(runway({ parts: { ...parts, cardBills: { cents: 0, count: 1 } } }));
      expect(paced.container.querySelector("[data-row=cards]")).toBeNull();
      expect(flat(paced.container.querySelector("[data-row=bills] dt")?.textContent)).toBe("Laskut ennen palkkapäivää 3 laskua");
      // no bills is no count: "0 laskua" would stand alone on its line
      const none = { ...parts, bills: { cents: 0, count: 0 } };
      expect(flat(ledgerOf(runway({ parts: none })).container.querySelector("[data-row=bills] dt")?.textContent)).toBe("Muut laskut ennen palkkapäivää");
    });

    it("tells a regular saving before the payday as its own row that still adds up to the figure", () => {
      const parts = { balanceCents: 500000, bills: { cents: -150000, count: 3 }, saving: { cents: -20000, count: 1 }, cardBills: { cents: -32050, count: 2 }, spending: { cents: -38950, lowCents: -45000, highCents: -30000 }, laterCards: { cents: 0, count: 0 }, pacedCards: { cents: 0, count: 0 } };
      const { rows, container } = ledgerOf(runway({ leftCents: 259000, parts }));
      expect(rows.map((r) => r[0])).toEqual(["balance", "bills", "saving", "cards", "spending"]);
      expect(flat(container.querySelector("[data-row=saving] dt")?.textContent)).toBe("Säästöön ennen palkkapäivää");
      expect(rows.reduce((sum, [, shown]) => sum + centsOf(shown!), 0)).toBe(259000);
    });

    it("names the range in the spending row", () => {
      const { container } = ledgerOf(runway());
      expect(flat(container.querySelector("[data-row=spending] dt")?.textContent)).toBe("Arvioitu kulutus 14 päivältä tavallisesti 300–450 €");
    });

    it("tells a card debt whose bill is after the payday as one quiet line that takes nothing off", () => {
      const parts = { ...runway().parts, laterCards: { cents: 239800, count: 1 } };
      const { container, rows } = ledgerOf(runway({ parts }));
      expect(flat(container.querySelector(".home-later-cards")?.textContent)).toBe("Korttivelka 2 398 €, jonka maksat palkasta 25.11.");
      expect(rows.map((r) => r[0])).toEqual(["balance", "bills", "spending"]);
      expect(ledgerOf(runway()).container.querySelector(".home-later-cards")).toBeNull();
    });

    it("tells the rest of a card paid in parts as one quiet line, and nothing when there is no rest", () => {
      const parts = { ...runway().parts, pacedCards: { cents: 48000, count: 1 } };
      const { container } = ledgerOf(runway({ parts }));
      expect(flat(container.querySelector(".home-later-cards")?.textContent)).toBe("Korttivelan loput 480 €, maksu omaan tahtiin");
      expect(ledgerOf(runway()).container.querySelector(".home-later-cards")).toBeNull();
    });

    it("on the payday says so", () => {
      expect(flat(ledgerOf(runway({ days: 0 })).container.querySelector("[data-row=left] .home-row-note")?.textContent)).toBe("Palkkapäivä tänään");
    });

    const hero = (data: unknown) => render(createElement(Payday, { data: data as DashboardData, today: "2026-11-11" })).container;
    const upcoming = (r: Runway, payday: unknown = null) => hero({ front: { upcoming: { rows: [], dueCents: 0, payday } }, home: { runway: { leftOnPayday: r }, findings: { payday: null } } });
    const line = (container: Element) => flat(container.querySelector(".hero-line")?.textContent);

    it("tells the sum left in one figure and line, with the parts in a fold under it", () => {
      const container = upcoming(runway());
      expect(container.querySelector(".hero-figure.is-bad")).toBeNull();
      expect(flat(container.querySelector(".hero-figure .fig")?.textContent)).toMatch(/^2 711/);
      expect(line(container)).toBe("jää palkkapäivänä 25.11.");
      expect(flat(container.querySelector("details > summary")?.textContent)).toBe("Mistä summa tulee");
      expect(container.querySelectorAll("details .home-rows > div").length).toBeGreaterThan(2);
    });

    it("below zero is the problem colour and the line tells it is missing", () => {
      const container = upcoming(runway({ leftCents: -213761 }));
      expect(container.querySelector(".hero-figure.is-bad")).not.toBeNull();
      expect(line(container)).toBe("puuttuu ennen palkkapäivää 25.11.");
      expect(flat(container.querySelector(".hero-figure .fig")?.textContent)).toMatch(/^2 138/);
      expect(flat(container.querySelector("[data-tile=left] .fig")?.textContent)).toBe("−2 137,61 €");
    });

    it("under 50 cents short is told to the cent, not as 0 €", () => {
      const container = upcoming(runway({ leftCents: -30 }));
      expect(flat(container.querySelector(".hero-figure")?.textContent)).toMatch(/^0,30/);
    });

    it("short only by the spending while a card is in use tells the two figures, not a shortfall", () => {
      const parts = { ...runway().parts, balanceCents: 9832, bills: { cents: 0, count: 0 }, cardBills: { cents: 0, count: 1 }, spending: { cents: -23960, lowCents: -37965, highCents: -10057 } };
      const container = upcoming(runway({ leftCents: -14128, parts }));
      expect(container.querySelector(".hero-figure.is-bad")).toBeNull();
      expect(flat(container.querySelector(".hero-note")?.textContent)).toBe("Ennen palkkapäivää 25.11. kulutus arviolta 240 €, käyttötileillä 98 €");
    });

    it("shows the pay, the bills from its day on and what they leave", () => {
      const container = upcoming(runway(), { date: "2026-11-25", payCents: 300000, billsCents: 120000, leftCents: 180000 });
      expect(flat(container.querySelector(".hero-pay-fig")?.textContent)).toMatch(/^3 000,00/);
      expect([...container.querySelectorAll(".home-payday dd")].map((d) => flat(d.textContent))).toEqual(["−1 200,00 €", "1 800,00 €"]);
    });

    it("with no range the line still tells the sum Käytettävissä leaves on the payday", () => {
      const nyt = { left: { known: true, payday: { date: "2026-11-25", name: "Esimerkki Oy" }, leftCents: 150_000, balanceCents: 400_000, days: 14 } };
      const container = hero({ front: { upcoming: { rows: [], dueCents: 0, payday: null } }, home: { runway: { leftOnPayday: { known: false } }, findings: { payday: null } }, nyt });
      expect(container.querySelector("details")).toBeNull();
      expect(flat(container.querySelector(".hero-figure .fig")?.textContent)).toMatch(/^1 500/);
      expect(line(container)).toBe("jää palkkapäivänä 25.11.");
    });
  });
});
