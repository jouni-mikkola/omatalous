/** The warning of a statement file's unread lines folds open to the first 50 and counts the rest. */
import { render, screen } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { UnreadLines } from "../src/pages/settings/UnreadLines.tsx";

describe("UnreadLines", () => {
  it("shows nothing for no lines", () => {
    const view = render(createElement(UnreadLines, { lines: [] }));
    expect(view.container.textContent).toBe("");
  });

  it("lists the first 50 lines and names how many more there are", () => {
    const lines = Array.from({ length: 52 }, (_, i) => `rivi-${i}`);
    const view = render(createElement(UnreadLines, { lines }));
    expect(screen.getByText("52 riviä jäi lukematta.")).toBeTruthy();
    expect(view.container.textContent).toContain("rivi-49");
    expect(view.container.textContent).not.toContain("rivi-50");
    expect(screen.getByText("Ja 2 muuta riviä.")).toBeTruthy();
  });
});
