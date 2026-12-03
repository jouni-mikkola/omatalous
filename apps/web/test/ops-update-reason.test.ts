/**
 * Asetukset > Palvelin: Tarkista päivitykset is off while the maintenance helper is not in use. The notice that says so
 * is in the Tila card, so the off button says why itself.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OpsStatus } from "../src/components/ops/OpsStatus.tsx";
import type { OpsState } from "../src/components/ops/types.ts";
import { rules } from "./css-kit.ts";

const AT = "2026-11-15T10:00:00Z";
const data: OpsState = { version: "0.10.0", build: "abc1234", helper: { status: "off", reason: "never", seenAt: null, version: null, outdated: false, tools: false, wakes: false, enableCommand: "" }, state: {}, requests: [], last: {}, active: false, readOnlyActive: false, now: AT };
const panel = (needsHelper: boolean) => renderToStaticMarkup(createElement(OpsStatus, { data, disabled: true, needsHelper, onCheck: () => {}, onRollback: () => {} }));
const button = (html: string) => /<button[^>]*>Tarkista päivitykset<\/button>/.exec(html)?.[0] ?? "";

describe("Versio: the off button says why", () => {
  it("names the helper beside the button and ties it to the button", () => {
    const html = panel(true);
    expect(html).toContain("Vaatii ylläpitoapurin.");
    const id = /aria-describedby="([^"]+)"/.exec(button(html))?.[1];
    expect(id).toBeTruthy();
    expect(html).toContain(`id="${id}"`);
  });

  it("says nothing more while the helper is in use", () => {
    const html = panel(false);
    expect(html).not.toContain("Vaatii ylläpitoapurin.");
    expect(button(html)).not.toContain("aria-describedby");
  });
});

describe("Turvallisuusloki: the filter", () => {
  // the longest kind made the select of Näytä 456 px wide at 1440 px
  it("keeps the select at a width a filter needs", () => {
    const css = rules(readFileSync(new URL("../src/styles/settings.css", import.meta.url), "utf8"));
    expect(css.find((r) => r.selector === ".field-inline select")?.body).toMatch(/max-width: min\(60vw, 18rem\)/);
  });
});
