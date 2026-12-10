import { describe, expect, it } from "vitest";
import { compare, deadFrom, frozenNames, hostFiles } from "./dead-code.mjs";

const HOST = `import * as api from "./api.ts";
import * as Axes from "./charts/Axes.tsx";
export const MODULES = Object.freeze({
  react: React,
  api,
  "charts/Axes": Axes,
});`;

describe("the second dead-code pass", () => {
  it("maps the keys of the module host to their files and freezes the names the contracts list", () => {
    const files = hostFiles(HOST);
    expect([...files]).toEqual([
      ["api", "apps/web/src/api.ts"],
      ["charts/Axes", "apps/web/src/charts/Axes.tsx"],
    ]);
    expect([...frozenNames([{ api: ["query"], "charts/Axes": ["ValueAxis"], react: ["useState"] }], files)]).toEqual(["apps/web/src/api.ts query", "apps/web/src/charts/Axes.tsx ValueAxis"]);
  });

  it("reads knip's report as file and name, a file nothing reaches as a star, and leaves the frozen names out", () => {
    const report = {
      issues: [
        { file: "apps/web/src/api.ts", files: [], exports: [{ name: "query" }, { name: "unused" }], types: [{ name: "Shape" }] },
        { file: "apps/web/src/gone.ts", files: [{ name: "apps/web/src/gone.ts" }], exports: [], types: [] },
      ],
    };
    expect([...deadFrom(report, new Set(["apps/web/src/api.ts query"]))].sort()).toEqual(["apps/web/src/api.ts Shape", "apps/web/src/api.ts unused", "apps/web/src/gone.ts *"]);
  });

  it("names what is new and what the baseline holds that is gone", () => {
    expect(compare(new Set(["a x", "b y"]), new Set(["b y", "c z"]))).toEqual({ fresh: ["a x"], stale: ["c z"] });
  });
});
