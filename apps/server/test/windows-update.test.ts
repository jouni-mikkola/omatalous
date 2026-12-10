/**
 * The parts of the Windows updater that need no Windows: its record, where it looks for a release, the download, and
 * the reading of a release archive. The change of version itself runs on a Windows runner (tools/ci/windows-update.ps1).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BundleRefused, LIMITS, readTarGz } from "../src/modules/tar.ts";
import { parseJournal } from "../src/windows/journal.ts";
import { layoutOf } from "../src/windows/layout.ts";
import { archiveName, download, GITHUB, latestRelease, newerThan, ReleaseError, type ReleaseSource, sourceOf } from "../src/windows/release-source.ts";
import { verifierOf } from "../src/windows/update-verify.ts";

const work = mkdtempSync(join(tmpdir(), "windows-update-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("the updater's record", () => {
  it("reads the running version, the one to go back to and a change under way", () => {
    const text = JSON.stringify({ current: "1.10.0", previous: { version: "1.9.2", copy: "C:\\d\\pre-update-1.db" }, pending: { version: "1.10.0", copy: null, to: "1.11.0" } });
    expect(parseJournal(text)).toEqual({ current: "1.10.0", previous: { version: "1.9.2", copy: "C:\\d\\pre-update-1.db" }, pending: { version: "1.10.0", copy: null, to: "1.11.0" } });
    expect(parseJournal(JSON.stringify({ current: "1.9.2" }))).toEqual({ current: "1.9.2", previous: null, pending: null });
  });

  it.each(["", "null", "[]", "{}", '{"current":"..\\\\..\\\\x"}', '{"current":"1.9"}', '{"current":7}'])("is not a record: %s", (text) => {
    expect(parseJournal(text)).toBeNull();
  });

  it("a version that is not X.Y.Z never names a folder to go back or forward to", () => {
    const j = parseJournal(JSON.stringify({ current: "1.9.2", previous: { version: "..\\evil" }, pending: { version: "1.9.2", to: "../x" } }));
    expect(j).toEqual({ current: "1.9.2", previous: null, pending: null });
  });
});

describe("which version is later", () => {
  it.each([
    ["1.10.0", "1.9.2", true],
    ["2.0.0", "1.99.99", true],
    ["1.9.3", "1.9.2", true],
    ["1.9.2", "1.9.2", false],
    ["1.9.1", "1.9.2", false],
    ["1.9.3-rc1", "1.9.2", false],
    ["v1.9.3", "1.9.2", false],
  ])("%s after %s: %s", (a, b, later) => {
    expect(newerThan(a, b)).toBe(later);
  });
});

describe("where the updater looks", () => {
  it("is GitHub unless the helper's own environment says OPS_TEST=1 and names a stub on this computer", () => {
    expect(sourceOf({})).toBe(GITHUB);
    expect(sourceOf({ OPS_T_RELEASES: "http://127.0.0.1:9000" })).toBe(GITHUB);
    expect(sourceOf({ OPS_TEST: "1", OPS_T_RELEASES: "http://example.com:9000" })).toBe(GITHUB);
    expect(sourceOf({ OPS_TEST: "1", OPS_T_RELEASES: "http://127.0.0.1:9000/x" })).toBe(GITHUB);
    expect(sourceOf({ OPS_TEST: "1", OPS_T_RELEASES: "http://127.0.0.1:9000" })).toMatchObject({ api: "http://127.0.0.1:9000", downloads: "http://127.0.0.1:9000/" });
    expect(GITHUB.api).toMatch(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+$/);
    expect(GITHUB.downloads).toMatch(/^https:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\/$/);
  });

  it("the signature is Sigstore's unless OPS_TEST=1 and OPS_T_SIGNATURE=digest are both set", async () => {
    const layout = layoutOf({});
    const archive = Buffer.from("an archive");
    const named = JSON.stringify({ omatalousTestDigest: createHash("sha256").update(archive).digest("hex") });
    const test = verifierOf({ OPS_TEST: "1", OPS_T_SIGNATURE: "digest" }, layout);
    await expect(test(archive, named, "0".repeat(40))).resolves.toContain("TEST");
    await expect(test(Buffer.from("another archive"), named, "0".repeat(40))).rejects.toThrow("the signature is refused");
    await expect(test(archive, "not json", "0".repeat(40))).rejects.toThrow("the signature is refused");
    // without both words the test signature is no signature: the real check is asked, and it refuses a revision that is none before it fetches anything
    for (const env of [{}, { OPS_TEST: "1" }, { OPS_T_SIGNATURE: "digest" }, { OPS_TEST: "0", OPS_T_SIGNATURE: "digest" }]) {
      expect(verifierOf(env, layout)).not.toBe(test);
    }
  });
});

describe("the latest release and its files", () => {
  const REVISION = "ab".repeat(20);
  let server: Server;
  let source: ReleaseSource;
  /** What the stub answers next, by path. */
  const answers = new Map<string, { status: number; body: string | Buffer }>();
  const file = (name: string, size: number, url = `${source.downloads}v1.10.0/${name}`) => ({ name, size, browser_download_url: url });
  const release = (assets: unknown[], more: Record<string, unknown> = {}) => {
    answers.set("/releases/latest", { status: 200, body: JSON.stringify({ tag_name: "v1.10.0", draft: false, prerelease: false, assets, ...more }) });
    answers.set("/commits/v1.10.0", { status: 200, body: `${REVISION}\n` });
  };
  const both = () => [file(archiveName("1.10.0"), 5), file(`${archiveName("1.10.0")}.sigstore.json`, 2)];

  beforeAll(async () => {
    server = createServer((req, res) => {
      const a = answers.get(req.url ?? "") ?? { status: 404, body: "" };
      res.writeHead(a.status).end(a.body);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    source = sourceOf({ OPS_TEST: "1", OPS_T_RELEASES: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
  });
  afterAll(() => server.close());

  it("names the version, the revision of its tag and the two files", async () => {
    release(both());
    expect(await latestRelease(source)).toEqual({
      version: "1.10.0",
      revision: REVISION,
      archive: { url: `${source.downloads}v1.10.0/omatalous-1.10.0-windows-x64.tar.gz`, size: 5 },
      bundle: { url: `${source.downloads}v1.10.0/omatalous-1.10.0-windows-x64.tar.gz.sigstore.json`, size: 2 },
    });
  });

  it("is nothing when there is no release, or the release has no Windows files, or one of them is elsewhere or too large", async () => {
    answers.clear();
    expect(await latestRelease(source)).toBeNull();
    release([file("omatalous-1.10.0-windows-x64-setup.exe", 5)]);
    expect(await latestRelease(source)).toBeNull();
    release([both()[0]]);
    expect(await latestRelease(source)).toBeNull();
    release([file(archiveName("1.10.0"), 5, `https://example.com/${archiveName("1.10.0")}`), both()[1]]);
    expect(await latestRelease(source)).toBeNull();
    release([file(archiveName("1.10.0"), 201 * 1024 * 1024), both()[1]]);
    expect(await latestRelease(source)).toBeNull();
    // the name of another version's file
    release([file(archiveName("1.10.1"), 5), both()[1]]);
    expect(await latestRelease(source)).toBeNull();
  });

  it("refuses an answer that names no release version, a pre-release, a missing revision and GitHub's limit", async () => {
    release(both(), { tag_name: "nightly" });
    await expect(latestRelease(source)).rejects.toThrow(ReleaseError);
    release(both(), { prerelease: true });
    await expect(latestRelease(source)).rejects.toThrow(ReleaseError);
    release(both());
    answers.set("/commits/v1.10.0", { status: 200, body: "main" });
    await expect(latestRelease(source)).rejects.toThrow("which revision");
    answers.set("/releases/latest", { status: 403, body: "" });
    await expect(latestRelease(source)).rejects.toThrow("in an hour");
    answers.set("/releases/latest", { status: 500, body: "" });
    await expect(latestRelease(source)).rejects.toThrow("500");
  });

  it("a download gets its name only when it is the size the release says", async () => {
    const to = join(work, "got.bin");
    answers.set("/v1.10.0/a.bin", { status: 200, body: Buffer.from("12345") });
    await download(source, { url: `${source.downloads}v1.10.0/a.bin`, size: 5 }, to);
    expect(readFileSync(to, "utf8")).toBe("12345");
    for (const size of [4, 6]) {
      const other = join(work, `not-${size}.bin`);
      await expect(download(source, { url: `${source.downloads}v1.10.0/a.bin`, size }, other)).rejects.toThrow(ReleaseError);
      expect(existsSync(other) || existsSync(`${other}.part`)).toBe(false);
    }
    await expect(download(source, { url: `${source.downloads}v1.10.0/missing.bin`, size: 5 }, join(work, "m.bin"))).rejects.toThrow("404");
    await expect(download(source, { url: "http://127.0.0.1:1/a.bin", size: 5 }, join(work, "e.bin"))).rejects.toThrow("not the project's release folder");
  });
});

// the archive is packed by GNU tar in the release workflow; the Windows runner unpacks one for real
describe.skipIf(process.platform === "win32")("a release archive, packed from inside its folder", () => {
  const RELEASE = { ...LIMITS, dotSlash: true };
  function pack(format: string): Buffer {
    const dir = join(work, `payload-${format}`);
    mkdirSync(join(dir, "dist"), { recursive: true });
    writeFileSync(join(dir, "manifest.json"), "{}");
    writeFileSync(join(dir, "dist", "node.js"), "// the server");
    const out = join(work, `${format}.tar.gz`);
    execFileSync("tar", ["-C", dir, `--format=${format}`, "--sort=name", "--owner=0", "--group=0", "--numeric-owner", "-czf", out, "."]);
    return readFileSync(out);
  }

  it("is read with its ./ dropped, and only where the caller says the archive is such", () => {
    const tar = readTarGz(pack("ustar"), RELEASE);
    expect([...tar.files.keys()].sort()).toEqual(["dist/node.js", "manifest.json"]);
    expect([...tar.dirs]).toEqual(["dist"]);
    expect(tar.files.get("dist/node.js")!.toString()).toBe("// the server");
    // a module bundle keeps its rule: no name with a dot segment
    expect(() => readTarGz(pack("ustar"))).toThrow(BundleRefused);
  });

  it("is refused in another tar format than ustar", () => {
    expect(() => readTarGz(pack("gnu"), RELEASE)).toThrow("tar is not ustar");
  });
});
