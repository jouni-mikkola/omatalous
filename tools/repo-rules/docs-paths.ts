/**
 * The detector of rule 56 (docs-paths-rules.ts): a path in backticks in a document names a file or folder of the repo.
 * A path that starts with a top folder of the repo is checked; a short name (`registry.ts`), a glob, a placeholder
 * (`<version>`), a path with a variable part (`X.Y.Z`, `NNNN`) and a built file (`dist/`) are not. The dated notes stay as written.
 */
import type { Finding } from "./lib.ts";

/** The folders of the repo root a document names its paths from. */
const ROOTS = ["apps", "packages", "tools", "docs", "scripts", "e2e", "relay", "contracts", "deploy", "release", "changelog.d", "project.json", "knip.json"];

const DATED = /^docs\/(?:audit|research|adr)\/|^CHANGELOG\.md$/;

/** The documents the rule reads: the markdown of `docs/` and the root, less the notes that are dated: the audits, the research, the decision records and the changelog. */
export const isCheckedDocument = (file: string): boolean => /\.md$/.test(file) && !DATED.test(file) && (file.startsWith("docs/") || !file.includes("/"));

/** The path a backticked text names, with a line number or a trailing slash taken off, or null when it is not a plain path of the repo. */
export function pathOf(text: string): string | null {
  const plain = text.replace(/:\d+(?:[-:]\d+)*$/, "").replace(/\/$/, "");
  if (!/^[\w.@-]+(?:\/[\w.@-]+)*$/.test(plain)) return null;
  const parts = plain.split("/");
  // a version or a number written as a letter pattern, and what a build writes, are not files of the repo
  if (parts.some((p) => /^dist$|X\.Y\.Z|NNNN/.test(p))) return null;
  return ROOTS.includes(parts[0]!) ? plain : null;
}

/** Each backticked path of `text` that is neither a file nor the folder of one in `files`. */
export function missingPaths(text: string, files: ReadonlySet<string>, folders: ReadonlySet<string>): Omit<Finding, "file">[] {
  const found: Omit<Finding, "file">[] = [];
  text.split("\n").forEach((line, i) => {
    for (const m of line.matchAll(/`([^`\s]+)`/g)) {
      const path = pathOf(m[1]!);
      if (path && !files.has(path) && !folders.has(path)) found.push({ line: i + 1, why: `\`${path}\` is not in the repo` });
    }
  });
  return found;
}

/** The folders that hold a file of `files`, at every depth. */
export function foldersOf(files: readonly string[]): Set<string> {
  const folders = new Set<string>();
  for (const f of files) for (let at = f.lastIndexOf("/"); at > 0; at = f.lastIndexOf("/", at - 1)) folders.add(f.slice(0, at));
  return folders;
}
