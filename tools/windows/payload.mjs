#!/usr/bin/env node
/**
 * Assembles the folder a Windows install runs from, out of the built app (`pnpm build`) and two programs fetched by
 * pinned address and SHA-256 (pins.json): node.exe and the service wrapper WinSW.
 *
 *   node tools/windows/payload.mjs <out folder> [--cache <folder>] [--app <folder>]
 *
 *   <out>/node.exe                          the runtime, as Node.js ships it
 *   <out>/dist/node.js, win-helper.js       the server and the Windows helper
 *   <out>/migrations, public, module_signers, LICENSE, THIRD_PARTY_NOTICES
 *   <out>/service/omatalous-service.exe     WinSW, renamed
 *   <out>/omatalous.ico                     the app's icon for the shortcuts and the installer (ico.mjs)
 *   <out>/manifest.json                     version, commit and the two pins
 *
 * It runs on any system: nothing is executed, files are only fetched, checked and copied. A download whose hash differs
 * from the pin stops it. --cache keeps the downloads between runs (default: <out>/../payload-cache).
 * COMMIT names the commit in the manifest (default: `git rev-parse HEAD`).
 *
 * --app takes the app from a copy of the release image's /app folder (dist, migrations, public, module_signers, LICENSE,
 * THIRD_PARTY_NOTICES) and not from the build tree: the release workflow ships to Windows the very files of the image
 * it has smoke tested. VERSION then names the version, and it must be the tree's.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { icoFrom } from "./ico.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MAX_BYTES = 200 * 1024 * 1024;

const fail = (message) => {
  console.error(`payload: ${message}`);
  process.exit(1);
};

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

/** The file of a pin, from the cache when its hash is right, else fetched and checked. */
async function pinned(name, pin, cache) {
  const file = join(cache, `${name}-${pin.version}-${pin.sha256.slice(0, 12)}`);
  if (existsSync(file) && sha256(readFileSync(file)) === pin.sha256) return file;
  if (!pin.url.startsWith("https://")) fail(`${name}: the pin is not an https address`);
  const res = await fetch(pin.url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
  if (!res.ok) fail(`${name}: ${pin.url} answered ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) fail(`${name}: the download is over ${MAX_BYTES} bytes`);
  const got = sha256(body);
  if (got !== pin.sha256) fail(`${name}: the download has SHA-256 ${got}, the pin says ${pin.sha256}`);
  mkdirSync(cache, { recursive: true });
  writeFileSync(file, body);
  return file;
}

const args = process.argv.slice(2);
const cacheAt = args.indexOf("--cache");
const cacheArg = cacheAt >= 0 ? args.splice(cacheAt, 2)[1] : undefined;
const appAt = args.indexOf("--app");
const appArg = appAt >= 0 ? args.splice(appAt, 2)[1] : undefined;
if (args.length !== 1 || (cacheAt >= 0 && !cacheArg) || (appAt >= 0 && !appArg)) fail("usage: payload.mjs <out folder> [--cache <folder>] [--app <folder>]");
const out = resolve(args[0]);
const cache = resolve(cacheArg ?? join(out, "..", "payload-cache"));

const app = appArg ? resolve(appArg) : undefined;
const built = app
  ? { server: join(app, "dist/node.js"), helper: join(app, "dist/win-helper.js"), web: join(app, "public"), migrations: join(app, "migrations"), signers: join(app, "module_signers"), notices: app }
  : { server: join(ROOT, "apps/server/dist/node.js"), helper: join(ROOT, "apps/server/dist/win-helper.js"), web: join(ROOT, "apps/web/dist"), migrations: join(ROOT, "apps/server/migrations"), signers: join(ROOT, "release/module_signers"), notices: ROOT };
for (const [what, path] of Object.entries(built)) if (!existsSync(path)) fail(app ? `no ${path} (${what}) in the copy of the image's app folder` : `no ${path} (${what}): run pnpm build first`);

const pins = JSON.parse(readFileSync(join(ROOT, "tools/windows/pins.json"), "utf8"));
const version = JSON.parse(readFileSync(join(ROOT, "apps/server/package.json"), "utf8")).version;
if (process.env.VERSION && process.env.VERSION !== version) fail(`VERSION is ${process.env.VERSION}, the tree is ${version}`);
const commit = process.env.COMMIT || execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "dist", "private-migrations"), { recursive: true });
mkdirSync(join(out, "service"));
copyFileSync(await pinned("node", pins.node, cache), join(out, "node.exe"));
copyFileSync(await pinned("winsw", pins.winsw, cache), join(out, "service", "omatalous-service.exe"));
copyFileSync(built.server, join(out, "dist", "node.js"));
copyFileSync(built.helper, join(out, "dist", "win-helper.js"));
cpSync(built.migrations, join(out, "migrations"), { recursive: true });
cpSync(built.web, join(out, "public"), { recursive: true });
for (const file of ["LICENSE", "THIRD_PARTY_NOTICES"]) copyFileSync(join(built.notices, file), join(out, file));
copyFileSync(built.signers, join(out, "module_signers"));
const icon = (name) => readFileSync(join(built.web, "icons", name));
writeFileSync(join(out, "omatalous.ico"), icoFrom(icon("icon-192.png"), icon("icon-512.png")));
writeFileSync(join(out, "manifest.json"), `${JSON.stringify({ version, commit, node: pins.node.version, winsw: pins.winsw.version }, null, 2)}\n`);
console.log(`payload: Omatalous ${version} (${commit.slice(0, 12)}) with Node.js ${pins.node.version} and WinSW ${pins.winsw.version} in ${out}`);
