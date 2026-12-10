/**
 * Finds and downloads an add-on module bundle from the releases of the code's repository (docs/MODULES.md, "What the
 * host does", 1). HTTPS only; the token goes only to api.github.com, and a redirect (GitHub sends the asset from
 * another host) is followed only to an https address and without it. Nothing here logs: the code is a secret.
 */
import { readCapped } from "../platform/outbound.ts";
import { decryptBundle, type HouseholdKey, householdId, unwrapVersionKey } from "./grant.ts";
import { compareVersions, parseVersion } from "./semver.ts";
import { LIMITS } from "./tar.ts";

const API = "https://api.github.com";
const ASSET = /^module-(\d+\.\d+\.\d+)\.tar\.gz$/;
const ENCRYPTED_ASSET = /^module-(\d+\.\d+\.\d+)\.tar\.gz\.enc$/;
const KEYS_MAX = 1024 * 1024;
/** The nonce and the tag the encryption adds to a bundle. */
const ENCRYPTION_OVERHEAD = 28;
const LIST_MAX = 2 * 1024 * 1024;
const SIG_MAX = 8 * 1024;
const TIMEOUT_MS = 30_000;
/** How many of the newest releases are tried before the check gives up. */
const TRIED = 5;

export class FetchFailed extends Error {
  override name = "FetchFailed";
}

/** Where releases are read: a repository, and either a token that opens it or the household key that opens the encrypted files of a public one. */
export interface Access {
  repo: string;
  token: string | null;
  household: HouseholdKey | null;
}

/** The public release list has no entry for this household's key: the request is not approved yet, or was withdrawn. */
export class NotGranted extends Error {
  override name = "NotGranted";
}

export interface Candidate {
  version: string;
  bundleUrl: string;
  sigUrl: string;
  /** The wrapped keys of the encrypted files; null for a plain bundle. */
  keysUrl: string | null;
}

interface ReleaseAsset {
  name?: unknown;
  url?: unknown;
}
interface Release {
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

const apiAddress = (url: string) => url.startsWith(`${API}/`);

async function get(fetchImpl: typeof fetch, url: string, token: string | null, accept: string): Promise<Response> {
  let address = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!address.startsWith("https://")) throw new FetchFailed("a download address is not https");
    const headers: Record<string, string> = { Accept: accept, "User-Agent": "omatalous", "X-GitHub-Api-Version": "2022-11-28" };
    if (token && apiAddress(address)) headers.Authorization = `Bearer ${token}`;
    let res: Response;
    try {
      res = await fetchImpl(address, { headers, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new FetchFailed("the release service did not answer");
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      void res.body?.cancel().catch(() => {});
      if (!next) throw new FetchFailed("the release service sent a redirect with no address");
      address = new URL(next, address).href;
      continue;
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      void res.body?.cancel().catch(() => {});
      throw new FetchFailed("the code does not open the releases");
    }
    if (!res.ok) {
      void res.body?.cancel().catch(() => {});
      throw new FetchFailed("the release service answered with an error");
    }
    return res;
  }
  throw new FetchFailed("too many redirects");
}

/** The newest releases that carry both assets, newest first, at most TRIED. Drafts and prereleases are left out. */
export async function listCandidates(fetchImpl: typeof fetch, code: Access): Promise<Candidate[]> {
  const res = await get(fetchImpl, `${API}/repos/${code.repo}/releases?per_page=30`, code.token, "application/vnd.github+json");
  const body = await readCapped(res, LIST_MAX);
  if (!body) throw new FetchFailed("the list of releases is too long");
  let releases: unknown;
  try {
    releases = JSON.parse(Buffer.from(body).toString("utf8"));
  } catch {
    throw new FetchFailed("the list of releases is not JSON");
  }
  if (!Array.isArray(releases)) throw new FetchFailed("the list of releases is not a list");
  const out: Candidate[] = [];
  for (const r of releases as Release[]) {
    if (r.draft !== false || r.prerelease !== false || !Array.isArray(r.assets)) continue;
    const assets = r.assets as ReleaseAsset[];
    for (const a of assets) {
      const m = typeof a.name === "string" ? (code.household ? ENCRYPTED_ASSET : ASSET).exec(a.name) : null;
      if (!m || typeof a.url !== "string" || !apiAddress(a.url)) continue;
      const sig = assets.find((x) => x.name === `module-${m[1]}.tar.gz.sig`);
      if (!sig || typeof sig.url !== "string" || !apiAddress(sig.url)) continue;
      const keys = code.household ? assets.find((x) => x.name === `module-${m[1]}.keys.json`) : undefined;
      if (code.household && (!keys || typeof keys.url !== "string" || !apiAddress(keys.url))) continue;
      if (!out.some((c) => c.version === m[1])) out.push({ version: m[1]!, bundleUrl: a.url, sigUrl: sig.url, keysUrl: typeof keys?.url === "string" ? keys.url : null });
    }
  }
  return out.sort((a, b) => compareVersions(parseVersion(b.version)!, parseVersion(a.version)!)).slice(0, TRIED);
}

/** The bundle and its signature, each read up to its limit. */
export async function download(fetchImpl: typeof fetch, code: Access, c: Candidate): Promise<{ packed: Buffer; signature: Buffer }> {
  let versionKey: Buffer | null = null;
  if (code.household && c.keysUrl) {
    // the keys first: a household with no entry downloads no bundle
    const keys = await readCapped(await get(fetchImpl, c.keysUrl, null, "application/octet-stream"), KEYS_MAX);
    if (!keys) throw new FetchFailed("the list of keys is too long");
    const wrapped = grantOf(Buffer.from(keys), householdId(code.household.publicKey));
    if (!wrapped) throw new NotGranted();
    versionKey = unwrapVersionKey(wrapped, code.household);
    if (!versionKey) throw new FetchFailed("the key of the bundle does not open");
  }
  const fetched = await readCapped(await get(fetchImpl, c.bundleUrl, code.token, "application/octet-stream"), LIMITS.packedBytes + (versionKey ? ENCRYPTION_OVERHEAD : 0));
  if (!fetched) throw new FetchFailed("the bundle is too large");
  const signature = await readCapped(await get(fetchImpl, c.sigUrl, code.token, "application/octet-stream"), SIG_MAX);
  if (!signature) throw new FetchFailed("the signature is too large");
  const packed = versionKey ? decryptBundle(Buffer.from(fetched), versionKey, c.version) : Buffer.from(fetched);
  if (!packed) throw new FetchFailed("the bundle does not open with its key");
  return { packed, signature: Buffer.from(signature) };
}

/** `{ "grants": { "<household id>": "<wrapped key>" } }`: the entry of one household, or null. */
function grantOf(keys: Buffer, id: string): string | null {
  try {
    const grants = (JSON.parse(keys.toString("utf8")) as { grants?: Record<string, unknown> }).grants;
    const wrapped = grants && Object.hasOwn(grants, id) ? grants[id] : null;
    return typeof wrapped === "string" ? wrapped : null;
  } catch {
    throw new FetchFailed("the list of keys is not JSON");
  }
}
