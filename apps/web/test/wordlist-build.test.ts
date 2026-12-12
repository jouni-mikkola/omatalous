import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { browserWordLists } from "../wordlist-build.ts";

it("keeps every ordered alternative, company form and bank code in the browser build", () => {
  const source = readFileSync(new URL("../../../packages/core/src/wordlists.json", import.meta.url), "utf8");
  const data = JSON.parse(source);
  const shipped = JSON.parse(browserWordLists(source));
  expect(shipped.companyForms).toEqual(data.companyForms);
  expect(shipped.gamblingMcc).toEqual(data.gamblingMcc);
  expect(Object.keys(shipped.alternations)).toEqual(Object.keys(data.alternations));
  for (const name of Object.keys(data.alternations)) {
    expect(shipped.alternations[name]).toEqual({ alternatives: data.alternations[name].alternatives });
  }
});
