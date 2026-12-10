/**
 * The add-on module loader end to end (docs/MODULES.md): a bundle built and signed here with a throwaway key, served by a
 * fake release service, installed by the code, loaded at the next "start", with a route, a migration and its web files.
 * Every broken bundle is refused before any of it runs, and the code shows up nowhere.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EXTENSIONS } from "../src/extensions.ts";
import { NAV, REVIEW, SETTINGS, SETUP } from "../../web/src/nav.ts";
import { HELP_WORDS } from "../src/cli-usage.ts";
import { BundleRefused, checkBundle, NotForThisVersion, RESERVED_IDS } from "../src/modules/bundle.ts";
import { moduleCodeText, parseModuleCode } from "../src/modules/code.ts";
import { decryptBundle, encryptBundle, householdId, newHouseholdKey, newVersionKey, parseRequestText, requestText, unwrapVersionKey, wrapVersionKey } from "../src/modules/grant.ts";
import { PUBLIC_RELEASES } from "../src/modules/release-repo.ts";
import { MigrationError } from "../src/db/migrate.ts";
import { openDatabase } from "../src/db/open.ts";
import { SettingsRepo } from "../src/db/settings-repo.ts";
import { loadInstalledModule, MIGRATION_FAILED, openWithModule, type StartState } from "../src/modules/load.ts";
import { SecretBox } from "../src/security/secretbox.ts";
import { checkModuleBeforeStart, recheckModule } from "../src/services/modules.ts";
import { satisfies } from "../src/modules/semver.ts";
import { readActive } from "../src/modules/store.ts";
import { APP_VERSION } from "../src/version.ts";
import { NOW, scratchDir, setupApp } from "./helpers.ts";

const PASSWORD = "aino-salasana-123";
// a made-up value of the right shape: no real token is ever in a test
const TOKEN = "test_only_not_a_token_0123456789abcdef";
const REPO = "example-owner/example-addon";
const CODE = moduleCodeText({ repo: REPO, token: TOKEN });

let work: string;
let key: string;
let otherKey: string;
let signers: string;
const marks = globalThis as { __addonRan?: number };

function keygen(path: string) {
  execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "", "-f", path]);
}

beforeAll(() => {
  work = scratchDir("talous-modules-");
  key = join(work, "key");
  otherKey = join(work, "other");
  keygen(key);
  keygen(otherKey);
  const [type, b64] = readFileSync(`${key}.pub`, "utf8").trim().split(" ");
  signers = join(work, "signers");
  writeFileSync(signers, `omatalous-module namespaces="omatalous-module" ${type} ${b64}\n`);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));
afterEach(() => {
  EXTENSIONS.splice(0);
  vi.restoreAllMocks();
});

const SERVER = (id: string) => `
const host = globalThis[Symbol.for("omatalous.host")];
const { Hono } = host.modules.hono;
globalThis.__addonRan = (globalThis.__addonRan ?? 0) + 1;
export default function register(h) {
  h.addExtension({
    id: ${JSON.stringify(id)},
    label: "Esimerkki",
    routes: () => new Hono().get("/hello", (c) => c.json({ hello: c.get("user").username })),
    securityEvents: ["example_event"],
  });
}
`;
const WEB = `export default function register(h) { h.addExtension({ id: "example", page: { label: "Esimerkki", component: () => null } }); }\n`;
const MIGRATION = "-- migrate: compat 0.1.0\nCREATE TABLE example_note (id INTEGER PRIMARY KEY, user_id TEXT NOT NULL);\n";

function manifest(over: Record<string, unknown> = {}) {
  return JSON.stringify({ id: "example", version: "1.2.0", host: `>=0.1.0 <${Number(APP_VERSION.split(".")[0]) + 1}.0.0`, server: "server.mjs", web: "web.mjs", css: "web.css", migrations: "migrations/", ...over });
}

function sign(file: string, with_ = key): Buffer {
  rmSync(`${file}.sig`, { force: true });
  execFileSync("ssh-keygen", ["-q", "-Y", "sign", "-f", with_, "-n", "omatalous-module", file], { stdio: "ignore" });
  return readFileSync(`${file}.sig`);
}

/** A bundle the way a module's release builds it: system tar in ustar form, then signed. */
function realBundle(name: string, over: Record<string, unknown> = {}, migration = MIGRATION): { packed: Buffer; signature: Buffer; file: string } {
  const dir = join(work, name);
  mkdirSync(join(dir, "migrations"), { recursive: true });
  writeFileSync(join(dir, "manifest.json"), manifest(over));
  writeFileSync(join(dir, "server.mjs"), SERVER("example"));
  writeFileSync(join(dir, "web.mjs"), WEB);
  writeFileSync(join(dir, "web.css"), ".example { color: inherit; }\n");
  writeFileSync(join(dir, "migrations", "9001_example.sql"), migration);
  const file = join(work, `${name}.tar.gz`);
  execFileSync("tar", ["--format=ustar", "--owner=0", "--group=0", "-czf", file, "-C", dir, "manifest.json", "server.mjs", "web.mjs", "web.css", "migrations"]);
  return { packed: readFileSync(file), signature: sign(file), file };
}

/** A tar written by hand, so an entry tar itself would refuse to write (a `..` path, a link) can be tested. */
function header(name: string, size: number, type: string, link = ""): Buffer {
  const h = Buffer.alloc(512);
  h.write(name, 0, 100, "utf8");
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(size.toString(8).padStart(11, "0") + "\0", 124);
  h.write("00000000000\0", 136);
  h.write(type, 156);
  h.write(link, 157, 100, "utf8");
  h.write("ustar\0", 257);
  h.write("00", 263);
  h.fill(" ", 148, 156);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, "0") + "\0 ", 148);
  return h;
}
function handTar(entries: { name: string; data?: string; type?: string; link?: string }[]): Buffer {
  const parts: Buffer[] = [];
  for (const e of entries) {
    const data = Buffer.from(e.data ?? "");
    parts.push(header(e.name, e.type === "2" || e.type === "1" ? 0 : data.length, e.type ?? "0", e.link));
    if (e.type !== "2" && e.type !== "1") parts.push(data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}
const ID = /^[a-z][a-z0-9-]{1,30}$/;
const BASE = [
  { name: "manifest.json", data: manifest({ css: undefined, migrations: undefined }) },
  { name: "server.mjs", data: SERVER("example") },
  { name: "web.mjs", data: WEB },
];
function signed(packed: Buffer, name: string, with_ = key) {
  const file = join(work, `${name}.tar.gz`);
  writeFileSync(file, packed);
  return { packed, signature: sign(file, with_) };
}

const opts = () => ({ signersFile: signers, appVersion: APP_VERSION, version: "1.2.0" });

/** GitHub's release API as far as the loader reads it, serving these bundles. */
function releaseService(bundles: Record<string, { packed: Buffer; signature: Buffer }>, seen: { url: string; auth: string | null }[] = []): typeof fetch {
  const api = `https://api.github.com/repos/${REPO}`;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const auth = new Headers(init?.headers).get("authorization");
    seen.push({ url, auth });
    if (url === `${api}/releases?per_page=30`) {
      const list = Object.keys(bundles).map((v, i) => ({
        draft: false,
        prerelease: false,
        assets: [
          { name: `module-${v}.tar.gz`, url: `${api}/releases/assets/${i * 2 + 1}` },
          { name: `module-${v}.tar.gz.sig`, url: `${api}/releases/assets/${i * 2 + 2}` },
        ],
      }));
      return new Response(JSON.stringify(list), { headers: { "content-type": "application/json" } });
    }
    const asset = /\/releases\/assets\/(\d+)$/.exec(url);
    if (asset) return new Response(null, { status: 302, headers: { location: `https://objects.example.net/blob/${asset[1]}` } });
    const blob = /^https:\/\/objects\.example\.net\/blob\/(\d+)$/.exec(url);
    if (blob) {
      const n = Number(blob[1]);
      const b = Object.values(bundles)[Math.floor((n - 1) / 2)]!;
      return new Response(new Uint8Array(n % 2 ? b.packed : b.signature));
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("the code", () => {
  it("reads back what moduleCodeText wrote and refuses everything else in one sentence that repeats none of it", () => {
    expect(parseModuleCode(CODE)).toEqual({ repo: REPO, token: TOKEN });
    for (const bad of ["", "omt1.", `omt2.${CODE.slice(5)}`, `${CODE}!`, moduleCodeText({ repo: "../x", token: TOKEN }), moduleCodeText({ repo: REPO, token: "short" }), `omt1.${Buffer.from(JSON.stringify({ repo: REPO, token: TOKEN, more: 1 })).toString("base64url")}`]) {
      expect(() => parseModuleCode(bad)).toThrow(/^Koodi ei kelpaa/);
    }
  });
});

describe("the host range", () => {
  it("follows the comparators of docs/MODULES.md", () => {
    expect(satisfies("1.0.0", ">=0.9.0 <1.1.0")).toBe(true);
    expect(satisfies("1.0.0-rc.1", "^1.0.0")).toBe(true);
    expect(satisfies("1.1.0", "~1.0.0")).toBe(false);
    expect(satisfies("0.3.4", "^0.3.0")).toBe(true);
    expect(satisfies("0.4.0", "^0.3.0")).toBe(false);
    expect(satisfies("2.0.0", "<1.0.0 || >=2.0.0")).toBe(true);
    expect(satisfies("1.0.0", "latest")).toBe(false);
  });
});

describe("a bundle", () => {
  it("passes when signed by a key of the signers file, made by tar --format=ustar", async () => {
    const b = realBundle("good");
    const checked = await checkBundle(b.packed, b.signature, opts());
    expect(checked.manifest.id).toBe("example");
    expect([...checked.files.keys()].sort()).toEqual(["manifest.json", "migrations/9001_example.sql", "server.mjs", "web.css", "web.mjs"]);
  });

  it("is refused for a signature of another key, a tampered tar, a `..` path, a symlink, a hard link, a stray file and another host range", async () => {
    const good = realBundle("refusals");
    const cases: [string, () => Promise<unknown>, RegExp][] = [
      ["other key", () => checkBundle(good.packed, signed(good.packed, "other", otherKey).signature, opts()), /signature/],
      ["no signature", () => checkBundle(good.packed, Buffer.alloc(0), opts()), /signature/],
      ["tampered", () => checkBundle(Buffer.concat([good.packed.subarray(0, 40), Buffer.from([good.packed[40]! ^ 1]), good.packed.subarray(41)]), good.signature, opts()), /signature/],
      ["dot dot", () => checkBundle(...pair(handTar([...BASE, { name: "../escape.mjs", data: "x" }]), "dotdot"), opts()), /not plain/],
      ["dot dot inside", () => checkBundle(...pair(handTar([...BASE, { name: "assets/../../x.mjs", data: "x" }]), "dotdot2"), opts()), /not plain/],
      ["absolute", () => checkBundle(...pair(handTar([...BASE, { name: "/etc/x.mjs", data: "x" }]), "absolute"), opts()), /not plain/],
      ["symlink", () => checkBundle(...pair(handTar([...BASE, { name: "assets/link.mjs", type: "2", link: "/etc/passwd" }]), "symlink"), opts()), /not a plain file/],
      ["hard link", () => checkBundle(...pair(handTar([...BASE, { name: "assets/hard.mjs", type: "1", link: "server.mjs" }]), "hardlink"), opts()), /not a plain file/],
      ["stray", () => checkBundle(...pair(handTar([...BASE, { name: "run.sh", data: "x" }]), "stray"), opts()), /may not have/],
      ["twice", () => checkBundle(...pair(handTar([...BASE, BASE[1]!]), "twice"), opts()), /twice/],
      ["no signers", () => checkBundle(good.packed, good.signature, { ...opts(), signersFile: null }), /trusts no/],
    ];
    for (const [what, run, why] of cases) {
      const err = await run().then(() => null, (e: unknown) => e);
      expect(err, what).toBeInstanceOf(BundleRefused);
      expect((err as Error).message, what).toMatch(why);
    }
    const old = realBundle("old-host", { host: "<0.0.1" });
    await expect(checkBundle(old.packed, old.signature, opts())).rejects.toBeInstanceOf(NotForThisVersion);
  });

  it("is refused for a migration with no compat floor, a malformed one or one above this version, which would stop the app the first start without the module", async () => {
    const withMigration = (sql: string, name: string) => {
      const entries = [{ name: "manifest.json", data: manifest({ css: undefined }) }, BASE[1]!, BASE[2]!, { name: "migrations/9001_example.sql", data: sql }];
      return pair(handTar(entries), name);
    };
    const table = "CREATE TABLE example_note (id INTEGER PRIMARY KEY);\n";
    const [major, minor, patch] = APP_VERSION.split(/[.-]/).map(Number);
    const cases: [string, string, RegExp][] = [
      ["no floor", table, /no compat floor/],
      ["malformed", `-- migrate: compat soon\n${table}`, /not a version/],
      ["above", `-- migrate: compat ${major}.${minor}.${patch! + 1}\n${table}`, /above this version/],
    ];
    for (const [what, sql, why] of cases) {
      const err = await checkBundle(...withMigration(sql, `floor-${what.replace(" ", "-")}`), opts()).then(() => null, (e: unknown) => e);
      expect(err, what).toBeInstanceOf(BundleRefused);
      expect((err as Error).message, what).toMatch(why);
    }
    const ok = await checkBundle(...withMigration(`-- migrate: compat ${major}.${minor}.${patch}\n${table}`, "floor-ok"), opts());
    expect(ok.files.has("migrations/9001_example.sql")).toBe(true);
  });

  it("is refused for an id the app uses itself, which would shadow a shared route and open it to a service token", async () => {
    for (const id of ["admin", "export", "security", "settings", "setup-code"]) {
      const entries = [{ name: "manifest.json", data: manifest({ id, css: undefined, migrations: undefined }) }, BASE[1]!, BASE[2]!];
      const err = await checkBundle(...pair(handTar(entries), `reserved-${id}`), opts()).then(() => null, (e: unknown) => e);
      expect(err, id).toBeInstanceOf(BundleRefused);
      expect((err as Error).message, id).toMatch(/uses itself/);
    }
  });

  it("reserves every first segment of a shared /api route, every shared page id and every shared CLI command", async () => {
    const { app } = await setupApp();
    const api = new Set(app.routes.map((r) => /^\/api\/([a-z][a-z0-9-]*)(\/|$)/.exec(r.path)?.[1]).filter((s) => s !== undefined));
    expect(api.size).toBeGreaterThan(20);
    const pages = [...NAV, REVIEW, SETTINGS, SETUP].map((p) => p.id);
    const cli = [...readFileSync(new URL("../src/cli.ts", import.meta.url), "utf8").matchAll(/group === "([a-z-]+)"/g)].map((m) => m[1]!);
    expect(cli.length).toBeGreaterThan(5);
    const words = HELP_WORDS.filter((w) => ID.test(w));
    for (const id of [...api, ...pages, ...cli, ...words, "modules"]) expect(RESERVED_IDS.has(id), id).toBe(true);
  });
});

function pair(packed: Buffer, name: string): [Buffer, Buffer] {
  const s = signed(packed, name);
  return [s.packed, s.signature];
}

describe("the code in Asetukset, then a start", () => {
  it("installs the newest fitting release, loads it at the next start with its route, migration and web files, and never shows the code", async () => {
    const root = join(work, "data-1", "modules");
    const logs: string[] = [];
    for (const level of ["log", "error", "warn", "info"] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logs.push(a.map(String).join(" ")));
    const seen: { url: string; auth: string | null }[] = [];
    const newer = realBundle("newer", { version: "1.3.0", host: "<0.0.1" });
    const fits = realBundle("fits");
    const service = releaseService({ "1.3.0": newer, "1.2.0": fits }, seen);

    // first start: no module
    const first = await setupApp({}, service, { modules: { root, signersFile: signers, start: { state: "none" } } });
    expect((await first.admin.call("GET", "/api/modules")).body).toEqual({ state: "none" });
    const wrong = await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: "väärä" });
    expect(wrong.status).toBe(403);
    expect(existsSync(root)).toBe(false);
    const bad = await first.admin.call("PUT", "/api/modules/code", { code: `${CODE.slice(0, 12)}`, password: PASSWORD });
    expect(bad.status).toBe(400);
    const put = await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ state: "pending", id: "example", version: "1.2.0" });
    expect(readActive(root)).toEqual({ id: "example", version: "1.2.0" });
    expect(marks.__addonRan).toBeUndefined();
    // the token went to the API host only, never to the host the asset came from
    expect(seen.filter((r) => r.auth !== null).every((r) => r.url.startsWith("https://api.github.com/"))).toBe(true);
    expect(seen.some((r) => r.url.startsWith("https://objects.example.net/") && r.auth === null)).toBe(true);
    const member = await first.member("eero");
    expect((await member.call("GET", "/api/modules")).status).toBe(403);
    expect((await member.call("PUT", "/api/modules/code", { code: CODE, password: "eero-uusi-salasana" })).status).toBe(403);

    // the next start loads it before the database opens
    const start = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", id: "example", version: "1.2.0", css: true });
    expect(marks.__addonRan).toBe(1);
    expect(EXTENSIONS.map((e) => e.id)).toEqual(["example"]);
    const second = await setupApp({}, service, { modules: { root, signersFile: signers, start } });
    expect((await second.admin.call("GET", "/api/example/hello")).body).toEqual({ hello: "aino" });
    expect((await second.client().call("GET", "/api/example/hello")).status).toBe(401);
    expect(await second.db.all("SELECT name FROM sqlite_master WHERE name = 'example_note'")).toHaveLength(1);
    const web = await second.admin.call("GET", "/modules/example/1.2.0/web.mjs");
    expect(web.status).toBe(200);
    expect(web.res.headers.get("content-type")).toMatch(/javascript/);
    expect((await second.client().call("GET", "/modules/example/1.2.0/web.mjs")).status).toBe(404);
    expect((await second.admin.call("GET", "/modules/example/1.2.0/server.mjs")).status).toBe(404);
    expect((await second.admin.call("GET", "/modules/example/1.2.0/manifest.json")).status).toBe(404);
    // a module that runs while this database has no code (its files put in place by hand, a database from before the
    // code) is told as running, with no code: no check looks for its next release
    expect((await second.admin.call("GET", "/api/modules")).body).toEqual({ state: "connected", id: "example", version: "1.2.0", label: "Esimerkki", noCode: true });
    // the code was set in another "process": this one has it in its settings too
    await second.s.settings.set("instance_module", (await first.s.settings.get("instance_module"))!);
    expect((await second.admin.call("GET", "/api/modules")).body).toEqual({ state: "connected", id: "example", version: "1.2.0", label: "Esimerkki" });

    // nowhere: responses, events, the export, the logs, the settings row in clear
    const events = await first.admin.call("GET", "/api/security/events");
    expect(events.body.events.map((e: { kind: string }) => e.kind)).toEqual(expect.arrayContaining(["module_code_set", "module_installed"]));
    const exported = await first.app.request("http://localhost:8080/api/data/export", { method: "POST", headers: { "X-Requested-With": "fetch", Cookie: first.admin.cookie } });
    const everything = [JSON.stringify(put.body), JSON.stringify(bad.body), JSON.stringify(wrong.body), JSON.stringify(events.body), await exported.text(), logs.join("\n"), (await first.s.settings.get("instance_module"))!];
    for (const text of everything) {
      expect(text).not.toContain(TOKEN);
      expect(text).not.toContain(CODE.slice(5, 40));
      expect(text).not.toContain(REPO);
    }

    // removal names no module; the running process keeps the module until a restart, and its line says none
    const removed = await second.admin.call("DELETE", "/api/modules/code", { password: PASSWORD });
    expect(removed.body).toEqual({ state: "none" });
    expect(readActive(root)).toBeNull();
    expect(await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION })).toEqual({ state: "none" });
    expect(existsSync(root)).toBe(true);
    expect(readdirSync(root)).toEqual([]);
  });

  it("keeps serving the web files after the code is removed, and the next start loads no module and deletes the files", async () => {
    const root = join(work, "data-9", "modules");
    const bundles: Record<string, { packed: Buffer; signature: Buffer }> = { "1.3.0": realBundle("remove-later", { version: "1.3.0" }) };
    const first = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    const start = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", id: "example", version: "1.3.0" });
    const running = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start } });
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(200);

    expect((await running.admin.call("DELETE", "/api/modules/code", { password: PASSWORD })).body).toEqual({ state: "none" });
    expect(readActive(root)).toBeNull();
    expect(existsSync(join(root, "active.json"))).toBe(false);
    // the open pages still load the module's files
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(200);
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.css")).status).toBe(200);

    // the next start loads nothing and removes the files, which nothing serves any more
    EXTENSIONS.splice(0);
    const before = marks.__addonRan;
    expect(await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION })).toEqual({ state: "none" });
    expect(marks.__addonRan).toBe(before);
    expect(EXTENSIONS).toHaveLength(0);
    expect(readdirSync(root)).toEqual([]);
    const restarted = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start: { state: "none" } } });
    expect((await restarted.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(404);
  });

  it("deletes nothing at start when active.json exists but is not one this code wrote, and nothing when there is no folder", async () => {
    const root = join(work, "data-10", "modules");
    expect(await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION })).toEqual({ state: "none" });
    const app = await setupApp({}, releaseService({ "1.2.0": realBundle("corrupt") }), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    writeFileSync(join(root, "active.json"), "{ not json");
    expect(await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION })).toEqual({ state: "none" });
    expect(existsSync(join(root, "example", "1.2.0", "bundle.tar.gz"))).toBe(true);
    expect(readFileSync(join(root, "active.json"), "utf8")).toBe("{ not json");
  });

  it("keeps serving the started version's web files after an update is installed, and the next start removes it", async () => {
    const root = join(work, "data-8", "modules");
    const bundles: Record<string, { packed: Buffer; signature: Buffer }> = { "1.3.0": realBundle("keep-running", { version: "1.3.0" }) };
    const first = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    const start = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", id: "example", version: "1.3.0" });
    const running = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start } });
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(200);

    // a newer release is installed while 1.3.0 runs: the running process still serves 1.3.0
    bundles["1.3.1"] = realBundle("keep-running-next", { version: "1.3.1" });
    await running.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(readActive(root)).toEqual({ id: "example", version: "1.3.1" });
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(200);
    expect((await running.admin.call("GET", "/modules/example/1.3.0/web.css")).status).toBe(200);

    // the next start loads 1.3.1 and removes 1.3.0, which nothing serves any more
    EXTENSIONS.splice(0);
    const next = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(next).toMatchObject({ state: "connected", id: "example", version: "1.3.1" });
    expect(existsSync(join(root, "example", "1.3.0"))).toBe(false);
    expect(existsSync(join(root, "example", "1.3.1", "files", "web.mjs"))).toBe(true);
    const restarted = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start: next } });
    expect((await restarted.admin.call("GET", "/modules/example/1.3.1/web.mjs")).status).toBe(200);
    expect((await restarted.admin.call("GET", "/modules/example/1.3.0/web.mjs")).status).toBe(404);
  });

  it("refuses at start a kept bundle that was changed on disk, and runs nothing of it", async () => {
    const root = join(work, "data-2", "modules");
    const app = await setupApp({}, releaseService({ "1.2.0": realBundle("kept") }), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    const kept = join(root, "example", "1.2.0", "bundle.tar.gz");
    const bytes = readFileSync(kept);
    bytes[60] = bytes[60]! ^ 1;
    writeFileSync(kept, bytes);
    const before = marks.__addonRan;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION })).toMatchObject({ state: "refused", reason: expect.stringMatching(/signature/) });
    expect(marks.__addonRan).toBe(before);
    expect(EXTENSIONS).toHaveLength(0);
    expect(existsSync(join(root, "example", "1.2.0", "files"))).toBe(false);
  });

  it("waits when no release fits this version, and installs nothing", async () => {
    const root = join(work, "data-3", "modules");
    const app = await setupApp({}, releaseService({ "1.3.0": realBundle("future", { version: "1.3.0", host: "<0.0.1" }) }), { modules: { root, signersFile: signers, start: { state: "none" } } });
    const put = await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(put.body).toEqual({ state: "waiting" });
    expect(readActive(root)).toBeNull();
  });

  it("never goes back to an older signed release while the installed one fits, and does when it waits for another app version", async () => {
    const root = join(work, "data-5", "modules");
    const newer = realBundle("down-newer", { version: "1.3.0" });
    const older = realBundle("down-older");
    const modules = (start: StartState) => ({ modules: { root, signersFile: signers, start } });
    const first = await setupApp({}, releaseService({ "1.3.0": newer, "1.2.0": older }), modules({ state: "none" }));
    await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(readActive(root)).toEqual({ id: "example", version: "1.3.0" });

    // the release list lost 1.3.0 (deleted, or a list of someone else's): the installed one stays, loaded or not yet
    for (const start of [{ state: "none" }, { state: "connected", id: "example", version: "1.3.0", filesDir: root, css: false }] as StartState[]) {
      const later = await setupApp({}, releaseService({ "1.2.0": older }), modules(start));
      await later.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
      expect(readActive(root), start.state).toEqual({ id: "example", version: "1.3.0" });
    }

    // the app was rolled back and 1.3.0 is not for it: the older one that fits is taken
    const rolledBack = await setupApp({}, releaseService({ "1.2.0": older }), modules({ state: "waiting", id: "example", version: "1.3.0" }));
    await rolledBack.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(readActive(root)).toEqual({ id: "example", version: "1.2.0" });
  });

  it("keeps the highest installed version as a floor when the code and the folder are removed, so a new code cannot bring an older release back", async () => {
    const root = join(work, "data-6", "modules");
    const bundles: Record<string, { packed: Buffer; signature: Buffer }> = { "1.3.0": realBundle("floor-newer", { version: "1.3.0" }), "1.2.0": realBundle("floor-older") };
    const app = await setupApp({}, releaseService(bundles), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(readActive(root)).toEqual({ id: "example", version: "1.3.0" });
    expect((await app.admin.call("DELETE", "/api/modules/code", { password: PASSWORD })).body).toEqual({ state: "none" });
    expect(readActive(root)).toBeNull();

    // the release list lost 1.3.0: the code entered again finds only the older one and takes nothing
    delete bundles["1.3.0"];
    const again = await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(again.body).toEqual({ state: "refused", reason: "the release is older than a version this install has had" });
    expect(readActive(root)).toBeNull();

    // the same version again is no downgrade
    bundles["1.3.0"] = realBundle("floor-same", { version: "1.3.0" });
    await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(readActive(root)).toEqual({ id: "example", version: "1.3.0" });
  });

  it("leaves out at start a module whose own migration fails, and the app opens its database without it", async () => {
    const data = join(work, "data-7");
    const root = join(data, "modules");
    const broken = realBundle("broken-migration", {}, "-- migrate: compat 0.1.0\nCREATE TABLE example_note (id INTEGER PRIMARY KEY);\nINSERT INTO example_missing VALUES (1);\n");
    const app = await setupApp({}, releaseService({ "1.2.0": broken }), { modules: { root, signersFile: signers, start: { state: "none" } } });
    await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    const start = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", id: "example", version: "1.2.0" });

    // a shared migration's failure is not the module's: the start stops as before and the module stays
    await expect(openWithModule(start, () => Promise.reject(new MigrationError("Migration 0001_init.sql failed", "0001_init.sql")))).rejects.toThrow("0001_init.sql");
    expect(EXTENSIONS.map((e) => e.id)).toEqual(["example"]);

    const dbPath = join(data, "banking.db");
    const r = await openWithModule(start, () => openDatabase(dbPath));
    expect(r.start).toEqual({ state: "refused", id: "example", version: "1.2.0", reason: MIGRATION_FAILED });
    expect(r.dropped).toContain("9001_example.sql");
    expect(EXTENSIONS).toHaveLength(0);
    expect(await r.opened.db.all("SELECT name FROM sqlite_master WHERE name IN ('users', 'example_note') ORDER BY name")).toEqual([{ name: "users" }]);
    r.opened.db.close();

    // the next start tries it again and leaves it out again, never a crash
    const again = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    const next = await openWithModule(again, () => openDatabase(dbPath));
    expect(next.start.state).toBe("refused");
    next.opened.db.close();

    // the admin sees the reason in Asetukset
    app.s.modules!.start = r.start;
    expect((await app.admin.call("GET", "/api/modules")).body).toEqual({ state: "refused", reason: MIGRATION_FAILED });
  });

  it("is refused when the release service signs with another key, with the reason and not the code", async () => {
    const root = join(work, "data-4", "modules");
    const b = realBundle("foreign");
    const app = await setupApp({}, releaseService({ "1.2.0": { packed: b.packed, signature: signed(b.packed, "foreign-other", otherKey).signature } }), { modules: { root, signersFile: signers, start: { state: "none" } } });
    const put = await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });
    expect(put.body).toEqual({ state: "refused", reason: "signature does not verify" });
    expect(readActive(root)).toBeNull();
  });
});

const SECRET = "test-secret-that-is-long-enough-0123456789";

/** A database file with the code sealed as the app seals it, which the check before the start reads without writing. */
async function databaseWithCode(name: string, o: { code?: boolean; status?: Record<string, unknown> } = {}) {
  const data = join(work, name);
  const dbPath = join(data, "banking.db");
  const { db } = await openDatabase(dbPath);
  const settings = new SettingsRepo(db);
  if (o.code !== false) await settings.set("instance_module", JSON.stringify({ keyEnc: await (await SecretBox.fromSecret(SECRET)).seal(CODE, "instance:module") }));
  if (o.status) await settings.set("module_status", JSON.stringify(o.status));
  return { db, settings, dbPath, root: join(data, "modules") };
}
const statusAt = (ms: number, over: Record<string, unknown> = {}) => ({ state: "installed", id: "example", version: "1.2.0", appVersion: APP_VERSION, at: new Date(NOW.getTime() - ms).toISOString(), ...over });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Database = Awaited<ReturnType<typeof databaseWithCode>>;
const beforeStart = (d: Database, fetchImpl: typeof fetch, extra: { deadlineMs?: number } = {}) =>
  checkModuleBeforeStart({ dbPath: d.dbPath, appSecret: SECRET, root: d.root, signersFile: signers, appVersion: APP_VERSION, fetch: fetchImpl, now: () => NOW, ...extra });

describe("the check before the start", () => {
  it("installs a new release before the load, so this start runs it, and writes down what it found once the database is open", async () => {
    const d = await databaseWithCode("start-1");
    const seen: { url: string; auth: string | null }[] = [];
    await beforeStart(d, releaseService({ "1.2.0": realBundle("start-new") }, seen));
    expect(readActive(d.root)).toEqual({ id: "example", version: "1.2.0" });
    // nothing was written to the database file by the check
    expect(await d.settings.get("module_status")).toBeNull();
    expect(await d.settings.get("module_floor")).toBeNull();

    // the load that follows in the same start runs it
    const start = await loadInstalledModule({ root: d.root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", id: "example", version: "1.2.0" });

    // the database opens, the check after it writes down the outcome and does not fetch again
    const app = await setupApp({}, releaseService({}, seen), { modules: { root: d.root, signersFile: signers, start } });
    await app.s.settings.set("instance_module", (await d.settings.get("instance_module"))!);
    const fetched = seen.length;
    await recheckModule(app.s);
    expect(seen.length).toBe(fetched);
    expect(JSON.parse((await app.s.settings.get("module_status"))!)).toMatchObject({ state: "installed", id: "example", version: "1.2.0", appVersion: APP_VERSION });
    expect(JSON.parse((await app.s.settings.get("module_floor"))!)).toEqual({ example: "1.2.0" });
    const events = await app.admin.call("GET", "/api/security/events");
    expect(events.body.events.map((e: { kind: string }) => e.kind)).toContain("module_installed");
    expect((await app.admin.call("GET", "/api/modules")).body).toEqual({ state: "connected", id: "example", version: "1.2.0", label: "Esimerkki" });
    d.db.close();
  });

  it("looks only when the last check is older than an hour, the app version changed or none was made, and only with a code", async () => {
    const cases: [string, Record<string, unknown> | undefined, boolean, boolean][] = [
      ["fresh", statusAt(30 * MINUTE), false, true],
      ["an hour old", statusAt(HOUR + MINUTE), true, true],
      ["another app version", statusAt(MINUTE, { appVersion: "0.0.1" }), true, true],
      ["never checked", undefined, true, true],
      ["no code", statusAt(5 * HOUR), false, false],
    ];
    for (const [what, status, looks, code] of cases) {
      const d = await databaseWithCode(`start-age-${what.replace(/ /g, "-")}`, { code, status });
      const seen: { url: string; auth: string | null }[] = [];
      await beforeStart(d, releaseService({}, seen));
      expect(seen.length > 0, what).toBe(looks);
      // what a look found is written by the check after the start, which this test does not make
      await recheckModule((await setupApp()).s);
      d.db.close();
    }
    // a data folder with no database yet is a first start: nothing to read, nothing thrown
    const none: typeof fetch = () => Promise.reject(new Error("must not be called"));
    await expect(checkModuleBeforeStart({ dbPath: join(work, "start-no-db", "banking.db"), appSecret: SECRET, root: join(work, "start-no-db", "modules"), signersFile: signers, appVersion: APP_VERSION, fetch: none })).resolves.toBeUndefined();
    expect(existsSync(join(work, "start-no-db"))).toBe(false);
  });

  it("never holds the start: a release service that does not answer ends at the deadline, and one that fails leaves an installed module alone", async () => {
    const hang: typeof fetch = (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    const d = await databaseWithCode("start-hang");
    const began = Date.now();
    await beforeStart(d, hang, { deadlineMs: 100 });
    expect(Date.now() - began).toBeLessThan(5000);
    expect(readActive(d.root)).toBeNull();
    const app = await setupApp();
    await recheckModule(app.s);
    d.db.close();

    const e = await databaseWithCode("start-failing");
    await beforeStart(e, releaseService({ "1.2.0": realBundle("start-kept") }));
    expect(readActive(e.root)).toEqual({ id: "example", version: "1.2.0" });
    await recheckModule((await setupApp()).s);
    const failing: typeof fetch = () => Promise.reject(new Error("offline"));
    await e.settings.set("module_status", JSON.stringify(statusAt(2 * HOUR)));
    await expect(beforeStart(e, failing)).resolves.toBeUndefined();
    expect(readActive(e.root)).toEqual({ id: "example", version: "1.2.0" });
    // the failed check wrote nothing over the status of the installed module
    expect(JSON.parse((await e.settings.get("module_status"))!)).toMatchObject({ state: "installed", version: "1.2.0" });
    e.db.close();
  });

  it("keeps the daily check of the hourly tick: a day old status is checked again, an hour old one is not", async () => {
    for (const [ageMs, looks] of [[2 * HOUR, false], [25 * HOUR, true]] as const) {
      const seen: { url: string; auth: string | null }[] = [];
      const app = await setupApp({}, releaseService({}, seen), { modules: { root: join(work, `daily-${ageMs}`, "modules"), signersFile: signers, start: { state: "none" } } });
      await app.s.settings.set("instance_module", JSON.stringify({ keyEnc: await (await SecretBox.fromSecret(SECRET)).seal(CODE, "instance:module") }));
      await app.s.settings.set("module_status", JSON.stringify(statusAt(ageMs)));
      await recheckModule(app.s);
      expect(seen.length > 0, String(ageMs)).toBe(looks);
    }
  });
});

describe("Tarkista päivitys (POST /api/modules/check)", () => {
  it("checks with no password, says which version it installed and whether a restart brings it in, and is limited to one every half minute", async () => {
    const root = join(work, "data-check", "modules");
    const bundles: Record<string, { packed: Buffer; signature: Buffer }> = { "1.2.0": realBundle("check-old") };
    let clock = NOW.getTime();
    const deps = (start: StartState) => ({ now: () => new Date(clock), modules: { root, signersFile: signers, start } });
    const first = await setupApp({}, releaseService(bundles), deps({ state: "none" }));

    // no code: nothing to check with
    const noCode = await first.admin.call("POST", "/api/modules/check");
    expect(noCode.status).toBe(400);
    expect(noCode.body.error).toBe("Lisäosan koodia ei ole tallennettu.");
    await first.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD });

    const member = await first.member("eero");
    expect((await member.call("POST", "/api/modules/check")).status).toBe(403);
    expect((await first.client().call("POST", "/api/modules/check")).status).toBe(401);

    // the version found is on the disk and waits for a restart
    bundles["1.3.0"] = realBundle("check-new", { version: "1.3.0" });
    const found = await first.admin.call("POST", "/api/modules/check");
    expect(found.status).toBe(200);
    expect(found.body).toEqual({ view: { state: "pending", id: "example", version: "1.3.0" }, checked: { version: "1.3.0", restart: true } });
    expect(readActive(root)).toEqual({ id: "example", version: "1.3.0" });

    // asked again at once: refused, and it says when to come back
    const again = await first.admin.call("POST", "/api/modules/check");
    expect(again.status).toBe(429);
    expect(Number(again.res.headers.get("retry-after"))).toBeGreaterThan(0);
    clock += 31_000;
    expect((await first.admin.call("POST", "/api/modules/check")).status).toBe(200);

    // a process that already runs the newest version needs no restart
    const start = await loadInstalledModule({ root, signersFile: signers, appVersion: APP_VERSION });
    expect(start).toMatchObject({ state: "connected", version: "1.3.0" });
    const running = await setupApp({}, releaseService(bundles), deps(start));
    await running.s.settings.set("instance_module", (await first.s.settings.get("instance_module"))!);
    const same = await running.admin.call("POST", "/api/modules/check");
    expect(same.body).toEqual({ view: { state: "connected", id: "example", version: "1.3.0", label: "Esimerkki" }, checked: { version: "1.3.0", restart: false } });

    // a release service with nothing that fits finds nothing, and the module that runs stays
    for (const v of Object.keys(bundles)) delete bundles[v];
    clock += 31_000;
    const nothing = await running.admin.call("POST", "/api/modules/check");
    expect(nothing.status).toBe(200);
    expect(nothing.body.checked).toBeNull();
    expect(nothing.body.view).toMatchObject({ state: "connected", version: "1.3.0" });
  });
});

/** The public release repository as the request flow reads it: encrypted bundles, their signatures and the wrapped keys. */
function publicService(file: { version: string; enc: Buffer; sig: Buffer; keys: () => string }, seen: { url: string; auth: string | null }[]): typeof fetch {
  const api = `https://api.github.com/repos/${PUBLIC_RELEASES}`;
  const assets: Record<string, () => Uint8Array> = { "1": () => file.enc, "2": () => file.sig, "3": () => Buffer.from(file.keys()) };
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push({ url, auth: new Headers(init?.headers).get("authorization") });
    if (url === `${api}/releases?per_page=30`) {
      const v = file.version;
      const list = [{ draft: false, prerelease: false, assets: [`module-${v}.tar.gz.enc`, `module-${v}.tar.gz.sig`, `module-${v}.keys.json`].map((name, i) => ({ name, url: `${api}/releases/assets/${i + 1}` })) }];
      return new Response(JSON.stringify(list));
    }
    const asset = /\/releases\/assets\/(\d)$/.exec(url);
    return asset ? new Response(new Uint8Array(assets[asset[1]!]!())) : new Response("not found", { status: 404 });
  }) as typeof fetch;
}

describe("access by request", () => {
  it("round trips a wrapped key and an encrypted bundle, and refuses another key, another version and a damaged file", () => {
    const mine = newHouseholdKey();
    const other = newHouseholdKey();
    const versionKey = newVersionKey();
    const wrapped = wrapVersionKey(versionKey, mine.publicKey);
    expect(unwrapVersionKey(wrapped, mine)?.equals(versionKey)).toBe(true);
    expect(unwrapVersionKey(wrapped, other)).toBeNull();
    const enc = encryptBundle(Buffer.from("tar"), versionKey, "1.2.0");
    expect(decryptBundle(enc, versionKey, "1.2.0")?.toString()).toBe("tar");
    expect(decryptBundle(enc, versionKey, "1.2.1")).toBeNull();
    enc[enc.length - 1]! ^= 1;
    expect(decryptBundle(enc, versionKey, "1.2.0")).toBeNull();
    const text = requestText(mine.publicKey, "Esimerkki");
    expect(parseRequestText(text)).toEqual({ publicKey: mine.publicKey, label: "Esimerkki" });
    expect(() => parseRequestText(text.slice(0, -4))).toThrow();
    expect(() => parseRequestText(requestText(Buffer.alloc(8).toString("base64url")))).toThrow();
  });

  it("asks once, waits unapproved, installs once the key list holds the household, and keeps the module when it is taken off the list", async () => {
    const root = join(work, "data-request", "modules");
    const bundle = realBundle("requested");
    const versionKey = newVersionKey();
    const file = { version: "1.2.0", enc: encryptBundle(bundle.packed, versionKey, "1.2.0"), sig: bundle.signature, keys: () => JSON.stringify({ grants: {} }) };
    const seen: { url: string; auth: string | null }[] = [];
    const app = await setupApp({}, publicService(file, seen), { modules: { root, signersFile: signers, start: { state: "none" } } });

    expect((await app.admin.call("POST", "/api/modules/check")).status).toBe(400);
    const made = await app.admin.call("POST", "/api/modules/request", { label: "Esimerkki" });
    expect(made.status).toBe(200);
    expect(made.body.state).toBe("requested");
    const again = await app.admin.call("POST", "/api/modules/request", {});
    expect(again.body).toEqual(made.body);
    expect((await (await app.member("eero")).call("POST", "/api/modules/request", {})).status).toBe(403);
    const { publicKey, label } = parseRequestText(made.body.request);
    expect(label).toBe("Esimerkki");
    // the private half is sealed, never in the answer
    expect(JSON.stringify(made.body)).not.toMatch(/privateKey/);
    expect(await app.s.settings.get("instance_module_request")).not.toContain(publicKey);

    // not approved: the status stays "requested" and no bundle is downloaded
    const waiting = await app.admin.call("POST", "/api/modules/check");
    expect(waiting.body).toEqual({ view: { state: "requested", request: made.body.request }, checked: null });
    expect(seen.some((r) => r.url.endsWith("/assets/1"))).toBe(false);
    expect(seen.every((r) => r.auth === null)).toBe(true);

    // approved
    file.keys = () => JSON.stringify({ grants: { [householdId(publicKey)]: wrapVersionKey(versionKey, publicKey), aaaaaaaaaaaaaaaa: wrapVersionKey(versionKey, newHouseholdKey().publicKey) } });
    await app.s.settings.delete("module_status");
    await recheckModule(app.s);
    expect(readActive(root)).toEqual({ id: "example", version: "1.2.0" });
    expect((await app.admin.call("GET", "/api/modules")).body).toEqual({ state: "pending", id: "example", version: "1.2.0" });

    // taken off the list later: the installed module stays
    file.keys = () => JSON.stringify({ grants: {} });
    await app.s.settings.delete("module_status");
    await recheckModule(app.s);
    expect(readActive(root)).toEqual({ id: "example", version: "1.2.0" });

    // a pasted code replaces the request
    expect((await app.admin.call("PUT", "/api/modules/code", { code: CODE, password: PASSWORD })).status).toBe(200);
    expect(await app.s.settings.get("instance_module_request")).toBeNull();
    expect((await app.admin.call("POST", "/api/modules/request", {})).status).toBe(400);
  });
});
