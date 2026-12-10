// node tools/ci/windows-next-version.mjs
// Makes this checkout say it is the next patch version (1.9.2 becomes 1.9.3) in the two places a version is written:
// apps/server/src/version.ts and apps/server/package.json. The test of the Windows updater builds the server once more
// after this, so it has a later version to update to. For a throw-away checkout on a runner: nothing puts it back.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const versionFile = join(root, "apps/server/src/version.ts");
const packageFile = join(root, "apps/server/package.json");

const source = readFileSync(versionFile, "utf8");
const found = /^export const APP_VERSION = "(\d+)\.(\d+)\.(\d+)";$/m.exec(source);
if (!found) {
  console.error("windows-next-version: version.ts names no X.Y.Z version");
  process.exit(1);
}
const now = `${found[1]}.${found[2]}.${found[3]}`;
const next = `${found[1]}.${found[2]}.${Number(found[3]) + 1}`;
const pkg = readFileSync(packageFile, "utf8");
if (!pkg.includes(`"version": "${now}"`)) {
  console.error(`windows-next-version: package.json is not version ${now}`);
  process.exit(1);
}
writeFileSync(versionFile, source.replace(found[0], `export const APP_VERSION = "${next}";`));
writeFileSync(packageFile, pkg.replace(`"version": "${now}"`, `"version": "${next}"`));
console.log(`windows-next-version: ${now} -> ${next}`);
