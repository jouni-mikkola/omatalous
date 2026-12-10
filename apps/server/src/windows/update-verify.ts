/**
 * The question the updater asks before it unpacks an archive: did this project's release workflow sign these bytes on
 * the release's revision. The answer is Sigstore's (release-signature.ts), with its trusted root kept in a folder only
 * the administrators write.
 *
 * The updater's own tests have no way to sign as the release workflow. For them, and only with OPS_TEST=1 and
 * OPS_T_SIGNATURE=digest in the helper's own environment, the signature file is `{"omatalousTestDigest": "<SHA-256>"}`
 * and must name the archive's digest. Whoever can set the environment of an elevated program owns the computer already.
 */
import { createHash } from "node:crypto";
import { win32 } from "node:path";
import type { Layout } from "./layout.ts";
import { fetchTrustedRoot, verifyReleaseFile } from "./release-signature.ts";

type Env = Record<string, string | undefined>;

/** Throws unless `bundle` vouches for `archive` on `revision`. Returns a line for the log that says who signed. */
export type Verify = (archive: Buffer, bundle: string, revision: string) => Promise<string>;

const bySigstore =
  (layout: Layout): Verify =>
  async (archive, bundle, revision) => {
    const root = await fetchTrustedRoot(win32.join(layout.updates, "sigstore")).catch((err: Error) => {
      throw new Error(`Sigstore's trusted root could not be fetched: ${err.message}`);
    });
    return `signed by ${verifyReleaseFile(archive, bundle, revision, root)}`;
  };

const byTestDigest: Verify = (archive, bundle) => {
  let said: unknown;
  try {
    said = (JSON.parse(bundle) as { omatalousTestDigest?: unknown }).omatalousTestDigest;
  } catch {
    said = undefined;
  }
  if (said !== createHash("sha256").update(archive).digest("hex")) return Promise.reject(new Error("the signature is refused: the test digest is not the archive's"));
  return Promise.resolve("TEST: the archive has the digest the test signature names (OPS_T_SIGNATURE=digest)");
};

export function verifierOf(env: Env, layout: Layout): Verify {
  return env.OPS_TEST === "1" && env.OPS_T_SIGNATURE === "digest" ? byTestDigest : bySigstore(layout);
}
