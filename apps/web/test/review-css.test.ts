import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { rules } from "./css-kit.ts";

const css = readFileSync(new URL("../src/styles/review.css", import.meta.url), "utf8");
const bodyOf = (selector: string) => rules(css).find((r) => r.selector === selector)?.body ?? "";

describe("the width of Tarkistettavat", () => {
  it("lets the page run its width, caps the open question's panel at 44 rem and gives what it holds no narrower measure", () => {
    expect(bodyOf(".review")).not.toMatch(/max-width|max-inline-size/);
    expect(bodyOf(".review-item")).toMatch(/max-inline-size:\s*44rem/);
    // a second cap inside the panel would stop its rows and answers short of the panel's edge
    expect(rules(css).filter((r) => /max-inline-size:\s*\d+ch/.test(r.body) && r.selector.includes(".review-"))).toEqual([]);
  });
});
