/**
 * Rule 56 of the repo rules: a path in backticks in a document names something that exists. The detector is in
 * docs-paths.ts, so its unit tests do not register the rule a second time.
 */
import { describe, it } from "vitest";
import { foldersOf, isCheckedDocument, missingPaths } from "./docs-paths.ts";
import { expectNoFindings, type Finding, readText, repoFiles } from "./lib.ts";

describe("repo rules: documents", () => {
  it("rule 56: a path in backticks in a document is a file or folder of the repo", () => {
    const files = new Set(repoFiles());
    const folders = foldersOf(repoFiles());
    const found: Finding[] = repoFiles()
      .filter(isCheckedDocument)
      .flatMap((file) => missingPaths(readText(file), files, folders).map((f) => ({ file, ...f })));
    expectNoFindings("document paths", found, "write the path the file has now, or take the sentence out when what it names is gone (docs/audit and docs/research keep their dated text).");
  });
});
