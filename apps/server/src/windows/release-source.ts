/**
 * Where a Windows install looks for a newer version: the project's latest release on GitHub, which GitHub keeps free of
 * drafts and pre-releases. The answer names the version, the revision its tag stands on, and the two files of the
 * update: the archive and its Sigstore bundle. Nothing here is trusted yet: `update.ts` takes the archive only after
 * its signature holds (release-signature.ts).
 *
 * The addresses are fixed in this file. A test may point them at a stub on this computer, and only with OPS_TEST=1 in
 * the helper's own environment (`testSource`).
 */
import { createWriteStream, renameSync, rmSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import project from "../../../../project.json";

const XYZ = /^(\d+)\.(\d+)\.(\d+)$/;
const MB = 1024 * 1024;
/** The archive is about 55 MB; a file over this is not one of ours. */
export const MAX_ARCHIVE_BYTES = 200 * MB;
const MAX_BUNDLE_BYTES = MB;

export interface ReleaseSource {
  /** `https://api.github.com/repos/<owner>/<repo>` */
  api: string;
  /** A file of a release is fetched only from an address that starts with this. */
  downloads: string;
  /** What the helper says it is, as GitHub asks of every client. */
  agent: string;
}

export const GITHUB: ReleaseSource = {
  api: `https://api.github.com/repos/${project.owner}/${project.repo}`,
  downloads: `https://github.com/${project.owner}/${project.repo}/releases/download/`,
  agent: "omatalous-windows-helper",
};

type Env = Record<string, string | undefined>;

/** A release stub on this computer, for the tests of the updater: OPS_TEST=1 and OPS_T_RELEASES=http://127.0.0.1:<port>. Anything else is GitHub. */
export function sourceOf(env: Env): ReleaseSource {
  const stub = env.OPS_T_RELEASES ?? "";
  if (env.OPS_TEST !== "1" || !/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(stub)) return GITHUB;
  return { api: stub, downloads: `${stub}/`, agent: GITHUB.agent };
}

export interface ReleaseFile {
  url: string;
  size: number;
}

export interface ReleaseOffer {
  version: string;
  /** The revision the release tag stands on: the signature must come from a run on it. */
  revision: string;
  archive: ReleaseFile;
  bundle: ReleaseFile;
}

/** Why no release could be read: said to the admin as it is. */
export class ReleaseError extends Error {
  override name = "ReleaseError";
}

/** True when `a` is a later version than `b`; both X.Y.Z. */
export function newerThan(a: string, b: string): boolean {
  const x = XYZ.exec(a);
  const y = XYZ.exec(b);
  if (!x || !y) return false;
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]);
  return false;
}

/** The name of a version's update archive, as the release workflow publishes it. */
export const archiveName = (version: string): string => `omatalous-${version}-windows-x64.tar.gz`;

async function ask(source: ReleaseSource, path: string, accept: string): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${source.api}${path}`, { headers: { Accept: accept, "User-Agent": source.agent, "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(30_000) });
  } catch {
    throw new ReleaseError("GitHub did not answer. Is this computer online?");
  }
  // how GitHub says the hour's requests from this address are used up (60 without a key)
  if (res.status === 403 || res.status === 429) throw new ReleaseError("GitHub takes no more requests from this address for now. Try again in an hour.");
  return res;
}

function fileOf(source: ReleaseSource, assets: unknown, name: string, max: number): ReleaseFile | null {
  if (!Array.isArray(assets)) return null;
  for (const a of assets as Record<string, unknown>[]) {
    if (typeof a !== "object" || a === null || a.name !== name) continue;
    const { browser_download_url: url, size } = a;
    if (typeof url !== "string" || !url.startsWith(source.downloads) || !url.endsWith(`/${name}`)) return null;
    if (!Number.isInteger(size) || (size as number) <= 0 || (size as number) > max) return null;
    return { url, size: size as number };
  }
  return null;
}

/**
 * The latest release, or null when the project has none or the latest one carries no Windows files (a release from
 * before them). Throws ReleaseError when GitHub gave no usable answer.
 */
export async function latestRelease(source: ReleaseSource): Promise<ReleaseOffer | null> {
  const res = await ask(source, "/releases/latest", "application/vnd.github+json");
  if (res.status === 404) return null;
  if (!res.ok) throw new ReleaseError(`GitHub answered ${res.status} about the latest release.`);
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const tag = body && typeof body.tag_name === "string" ? body.tag_name : "";
  // GitHub sends no draft or pre-release here; this is a second lock
  if (!body || !/^v\d+\.\d+\.\d+$/.test(tag) || body.draft === true || body.prerelease === true) throw new ReleaseError("GitHub's answer names no release version.");
  const version = tag.slice(1);
  const archive = fileOf(source, body.assets, archiveName(version), MAX_ARCHIVE_BYTES);
  const bundle = fileOf(source, body.assets, `${archiveName(version)}.sigstore.json`, MAX_BUNDLE_BYTES);
  if (!archive || !bundle) return null;
  const at = await ask(source, `/commits/${tag}`, "application/vnd.github.sha");
  const revision = at.ok ? (await at.text()).trim() : "";
  if (!/^[0-9a-f]{40}$/.test(revision)) throw new ReleaseError(`GitHub did not say which revision release ${version} stands on.`);
  return { version, revision, archive, bundle };
}

/**
 * Fetches one file of a release into `to`. The file gets its name only when all of it came and it is exactly the size
 * the release says; anything else leaves nothing behind and throws.
 */
export async function download(source: ReleaseSource, file: ReleaseFile, to: string): Promise<void> {
  const part = `${to}.part`;
  rmSync(part, { force: true });
  try {
    if (!file.url.startsWith(source.downloads)) throw new ReleaseError("the file's address is not the project's release folder");
    // GitHub hands a release file over through its storage address, so the redirect is followed; what arrives is checked by its signature
    const res = await fetch(file.url, { headers: { "User-Agent": source.agent }, redirect: "follow", signal: AbortSignal.timeout(900_000) });
    if (!res.ok || !res.body) throw new ReleaseError(`the download answered ${res.status}`);
    let got = 0;
    const counted = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]).on("data", (chunk: Buffer) => {
      got += chunk.length;
      if (got > file.size) counted.destroy(new ReleaseError("the download is larger than the release says"));
    });
    await pipeline(counted, createWriteStream(part));
    if (got !== file.size) throw new ReleaseError(`the download is ${got} bytes, the release says ${file.size}`);
    renameSync(part, to);
  } catch (err) {
    rmSync(part, { force: true });
    throw err instanceof ReleaseError ? err : new ReleaseError(`the download failed: ${(err as Error).message}`);
  }
}
