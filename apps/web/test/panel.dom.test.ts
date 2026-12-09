/** The tinted panel: its tone class, the headline with an accent span, the foot action, the hero figure and the chip. */
import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { HeroFigure } from "../src/components/HeroFigure.tsx";
import { Chip } from "../src/components/ui/Chip.tsx";
import { Accent, Panel } from "../src/components/ui/Panel.tsx";

describe("the tinted panel", () => {
  it("names itself by its headline, lights the accent span and puts the action in the foot", () => {
    const title = createElement("span", null, "Menot ovat ", createElement(Accent, null, "255 €"), " pienemmät");
    const { container } = render(createElement(Panel, { tone: "teal", kicker: "Joulukuu", title, action: createElement("a", { href: "#/x" }, "Kaikki") }));
    const panel = container.querySelector("section.panel.panel-teal")!;
    const heading = panel.querySelector("h2.finding")!;
    expect(panel.getAttribute("aria-labelledby")).toBe(heading.id);
    expect(heading.querySelector("em.accent")?.textContent).toBe("255 €");
    expect(panel.querySelector(".panel-foot a")?.textContent).toBe("Kaikki");
  });

  it("sets a shortfall figure apart and a chip carries its tone", () => {
    const { container } = render(createElement("div", null, createElement(HeroFigure, { text: "−421 €", bad: true }), createElement(Chip, { tone: "bad", children: "+1 €" })));
    expect(container.querySelector(".hero-figure.is-bad .fig-hero .fig-unit")?.textContent).toBe(" €");
    expect(container.querySelector(".pill.pill-bad")?.textContent).toBe("+1 €");
  });
});
