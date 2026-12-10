import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rules } from "./css-kit.ts";

const settings = rules(readFileSync(new URL("../src/styles/settings.css", import.meta.url), "utf8"));

describe("Tilit: the form of an account", () => {
  // Tilin nimi has a help line under its field. Aligned to the bottom, the row pushed the label Tyyppi below Tilin nimi.
  it("lines its fields up by the top, so the labels share a line", () => {
    expect(settings.find((r) => r.selector === ".account-form")?.body).toMatch(/align-items: start/);
  });
});
