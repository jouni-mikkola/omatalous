/**
 * The second dead-code pass. `knip` (the first, in `pnpm check`) counts every test as a user of an export and reads the
 * add-on module host's `import * as` as a use of every export of each shared file. This pass runs knip again on the
 * product files alone (`knip.dead.json`, production mode, the web module host left out of the graph), then gives back
 * the exports an installed add-on may call: the names `contracts/<version>/module-host.json` freezes.
 *
 * `packages/core/src/insights/` is core's public surface for the add-on's receipt answers (`ignore` in `knip.dead.json`,
 * which has no comments): the add-on calls it, so a test may be its only user in this repository.
 *
 * What is left and not in `tools/dead-code-baseline.txt` is new: an export or a file only a test uses. A test-only
 * helper is exported with the name in the baseline, which is the list of what is allowed to stay (`file name` per line,
 * `file *` for a whole file). A name that is no longer found is stale and also fails, so the list only shrinks.
 *   node tools/dead-code.mjs            check
 *   node tools/dead-code.mjs --update   write the baseline
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = join(root, "tools/dead-code-baseline.txt");
const HOST = "apps/web/src/module-host.ts";

/** The files of the shared modules by the key an add-on imports them with: `"charts/Axes": Axes` and `import * as Axes from "./charts/Axes.tsx"`. */
export function hostFiles(source) {
  const files = new Map([...source.matchAll(/import \* as (\w+) from "(\.[^"]+)";/g)].map((m) => [m[1], normalize(join(dirname(HOST), m[2]))]));
  // `key: Name,` and the shorthand `Name,`
  const keys = [...source.matchAll(/^\s+(?:"([^"]+)"|(\w+))(?:: (\w+))?,$/gm)];
  return new Map(keys.flatMap((m) => (files.has(m[3] ?? m[2]) ? [[m[1] ?? m[2], files.get(m[3] ?? m[2])]] : [])));
}

/** `file name` for each frozen export of each frozen module of every version, from the contract files. */
export function frozenNames(contracts, keyFile) {
  const frozen = new Set();
  for (const modules of contracts) {
    for (const [key, names] of Object.entries(modules)) {
      const file = keyFile.get(key);
      if (file) for (const name of names) frozen.add(`${file} ${name}`);
    }
  }
  return frozen;
}

/** What knip's JSON names as dead, as `file name` (`file *` for a file nothing reaches), less the frozen exports. */
export function deadFrom(report, frozen) {
  const found = new Set();
  for (const issue of report.issues) {
    if (issue.files.length > 0) found.add(`${issue.file} *`);
    for (const e of [...issue.exports, ...issue.types]) if (!frozen.has(`${issue.file} ${e.name}`)) found.add(`${issue.file} ${e.name}`);
  }
  return found;
}

/** The entries not in the baseline, and the baseline's entries not found any more. */
export function compare(found, baseline) {
  return { fresh: [...found].filter((x) => !baseline.has(x)).sort(), stale: [...baseline].filter((x) => !found.has(x)).sort() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = execFileSync("pnpm", ["-s", "knip", "--production", "-c", "knip.dead.json", "--reporter", "json", "--no-exit-code"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  const contracts = readdirSync(join(root, "contracts"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .flatMap((e) => {
      try {
        return [JSON.parse(readFileSync(join(root, "contracts", e.name, "module-host.json"), "utf8")).modules];
      } catch {
        return [];
      }
    });
  const found = deadFrom(JSON.parse(out), frozenNames(contracts, hostFiles(readFileSync(join(root, HOST), "utf8"))));
  if (process.argv.includes("--update")) {
    writeFileSync(BASELINE, [...found].sort().join("\n") + "\n");
    console.log(`dead code: ${found.size} entries written`);
  } else {
    const { fresh, stale } = compare(found, new Set(readFileSync(BASELINE, "utf8").split("\n").filter(Boolean)));
    for (const x of fresh) console.error(`dead code: new, no product file uses it: ${x}`);
    for (const x of stale) console.error(`dead code: used or gone now, take it out of tools/dead-code-baseline.txt: ${x}`);
    if (fresh.length + stale.length > 0) {
      console.error("dead code: delete the export and its test, or use it in a product file. The baseline is not grown to fit a new one.");
      process.exit(1);
    }
    console.log(`dead code: ${found.size} test-only entries, all in the baseline`);
  }
}
