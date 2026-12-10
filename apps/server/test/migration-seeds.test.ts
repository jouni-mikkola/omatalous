import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { scratchDir } from "./helpers.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SCRIPT = join(ROOT, "tools/release/fixture.mjs");
const FIXTURES = join(ROOT, "apps/server/test/fixtures/db");
const MIGRATIONS = join(ROOT, "apps/server/migrations");
const byVersion = (a: string, b: string) => a.localeCompare(b, "en", { numeric: true });

/** fixture.mjs --check-seeds: the rule the release applies when it writes the frozen database, run at PR time. */
function checkSeeds(version: string, dirs: { fixtures: string; seeds: string; migrations: string }) {
  const r = spawnSync(process.execPath, [SCRIPT, version, "--check-seeds", "--fixtures", dirs.fixtures, "--seeds", dirs.seeds, "--migrations", dirs.migrations], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

const fixtureVersions = readdirSync(FIXTURES).flatMap((f) => /^(\d+\.\d+\.\d+)\.sql$/.exec(f)?.[1] ?? []).sort(byVersion);
const newest = fixtureVersions[fixtureVersions.length - 1] as string;
const nextPatch = newest.replace(/\d+$/, (n) => String(Number(n) + 1));

// a tool of the release, which is prepared on Linux; on Windows its fixture load outlasts the test's time
describe.skipIf(process.platform === "win32")("seed rows of new tables (tools/release/fixture.mjs --check-seeds)", () => {
  it("every table the branch's migrations add to the newest frozen database has seed rows", () => {
    // the seeds of the release being prepared sit in the newest seeds folder above the newest fixture
    const unreleased = readdirSync(join(FIXTURES, "seeds")).filter((v) => byVersion(v, newest) > 0).sort(byVersion).pop() ?? nextPatch;
    const r = checkSeeds(unreleased, { fixtures: FIXTURES, seeds: join(FIXTURES, "seeds", unreleased), migrations: MIGRATIONS });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("refuses a new migration whose table has no seed rows and accepts it with them", () => {
    const work = scratchDir("talous-seeds-");
    const fixtures = join(work, "db");
    const migrations = join(work, "migrations");
    const seeds = join(work, "seeds");
    mkdirSync(fixtures);
    mkdirSync(seeds);
    cpSync(MIGRATIONS, migrations, { recursive: true });
    cpSync(join(FIXTURES, `${newest}.sql`), join(fixtures, `${newest}.sql`));
    const next = String(readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).length + 1).padStart(4, "0");
    writeFileSync(join(migrations, `${next}_seed_probe.sql`), "CREATE TABLE seed_probe (id INTEGER PRIMARY KEY, note TEXT NOT NULL);\n");

    const without = checkSeeds(nextPatch, { fixtures, seeds, migrations });
    expect(without.code).toBe(1);
    expect(without.err).toContain("the new table seed_probe has no rows");

    writeFileSync(join(seeds, "seed_probe.sql"), "-- one row of each kind\nINSERT INTO seed_probe (id, note) VALUES (1, 'x');\n");
    const withRows = checkSeeds(nextPatch, { fixtures, seeds, migrations });
    expect(withRows.err).toBe("");
    expect(withRows.code).toBe(0);
    expect(existsSync(join(fixtures, `${nextPatch}.sql`))).toBe(false);
  });
});
