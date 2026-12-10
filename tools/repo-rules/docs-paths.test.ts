import { describe, expect, it } from "vitest";
import { foldersOf, isCheckedDocument, missingPaths, pathOf } from "./docs-paths.ts";

describe("paths in documents", () => {
  it("checks a path from a top folder and leaves short names, globs, placeholders and other text", () => {
    expect(pathOf("apps/web/src/api.ts:12")).toBe("apps/web/src/api.ts");
    expect(pathOf("packages/core/src/")).toBe("packages/core/src");
    for (const text of ["registry.ts", "apps/*/src", "contracts/<version>/schema.sql", "pnpm check", "a/b.ts", "https://example.org/docs/x", "contracts/X.Y.Z", "apps/server/migrations/NNNN_name.sql", "apps/server/dist/node.js"]) expect(pathOf(text), text).toBeNull();
  });

  it("names a path that is neither a file nor a folder of one", () => {
    const files = ["apps/web/src/api.ts", "docs/MODULES.md"];
    const text = "See `apps/web/src/api.ts`, `apps/web/src` and `apps/web/src/gone.ts`.\nAnd `docs/GONE.md:3`.";
    expect(missingPaths(text, new Set(files), foldersOf(files))).toEqual([
      { line: 1, why: "`apps/web/src/gone.ts` is not in the repo" },
      { line: 2, why: "`docs/GONE.md` is not in the repo" },
    ]);
  });

  it("reads the documents of docs and the root, and not the dated notes", () => {
    expect([isCheckedDocument("docs/MODULES.md"), isCheckedDocument("README.md"), isCheckedDocument("docs/audit/2026.md"), isCheckedDocument("docs/adr/0003-x.md"), isCheckedDocument("CHANGELOG.md"), isCheckedDocument("apps/web/README.md")]).toEqual([true, true, false, false, false, false]);
  });
});
