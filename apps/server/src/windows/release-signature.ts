/**
 * The check of a release file's signature on Windows, where there is no cosign: the same question
 * `scripts/lib/release.sh` asks about an image. A file is taken only when its Sigstore bundle shows that this project's
 * release workflow signed these very bytes, through GitHub's own issuer, in a run on the commit that is expected.
 * Anything else throws: a changed byte, another workflow or repository, another issuer, another commit, a bundle that
 * does not read. There is no key of the project's own anywhere; what is trusted is Sigstore's public root.
 */
import { bundleFromJSON } from "@sigstore/bundle";
import { TrustedRoot } from "@sigstore/protobuf-specs";
import { getTrustedRoot } from "@sigstore/tuf";
import { toSignedEntity, toTrustMaterial, Verifier } from "@sigstore/verify";
import project from "../../../../project.json";

export interface SignerIdentity {
  /** The workflow that signed, as the certificate names it: `https://github.com/<owner>/<repo>/<workflow>@<ref>`. */
  workflow: RegExp;
  issuer: string;
}

const dots = (s: string) => s.replaceAll(".", "\\.");

/** This project's release workflow on a version tag or on main, and GitHub's token issuer. The same as SIGN_IDENTITY_REGEXP and SIGN_ISSUER of release.sh. */
export const RELEASE_SIGNER: SignerIdentity = {
  workflow: new RegExp(`^https://github\\.com/${dots(project.owner)}/${dots(project.repo)}/${dots(project.signerWorkflow)}@refs/(tags/v[0-9]+\\.[0-9]+\\.[0-9]+|heads/main)$`),
  issuer: "https://token.actions.githubusercontent.com",
};

/** The certificate field that carries the commit the signing run was on (Fulcio: GitHub Workflow SHA). */
const WORKFLOW_SHA_OID = [1, 3, 6, 1, 4, 1, 57264, 1, 3];

export type { TrustedRoot };

/** Sigstore's trusted root as a file of it holds it (the test fixture, or a copy that was fetched before). */
export const trustedRootFrom = (json: string): TrustedRoot => TrustedRoot.fromJSON(JSON.parse(json));

/**
 * Sigstore's current trusted root, fetched and checked through its update framework (TUF), which starts from the root
 * keys that ship inside this program. `cacheDir` keeps what was fetched between runs.
 */
export const fetchTrustedRoot = (cacheDir: string): Promise<TrustedRoot> => getTrustedRoot({ cachePath: cacheDir, timeout: 20_000 });

/**
 * Throws unless `bundle` (the text of a `.sigstore.json` file) proves that `signer` signed `file` in a run on `commit`.
 * Returns the workflow address the certificate names.
 */
export function verifyReleaseFile(file: Buffer, bundle: string, commit: string, root: TrustedRoot, signer: SignerIdentity = RELEASE_SIGNER): string {
  if (!/^[0-9a-f]{40}$/.test(commit)) throw new Error("the revision to check the signature against is not a full 40-character id");
  let parsed: ReturnType<typeof bundleFromJSON>;
  try {
    parsed = bundleFromJSON(JSON.parse(bundle));
  } catch {
    throw new Error("the signature file is not a Sigstore bundle");
  }
  if (parsed.content.$case !== "messageSignature") throw new Error("the signature file does not sign a file");
  try {
    // one entry in the public log and one in a certificate log, as cosign asks by default
    const verifier = new Verifier(toTrustMaterial(root), { tlogThreshold: 1, ctlogThreshold: 1 });
    const signed = verifier.verify(toSignedEntity(parsed, file), {
      subjectAlternativeName: signer.workflow,
      extensions: { issuer: signer.issuer },
      oids: [{ oid: { id: WORKFLOW_SHA_OID }, value: Buffer.from(commit, "ascii") }],
    });
    const name = signed.identity?.subjectAlternativeName;
    if (!name) throw new Error("the certificate names no signer");
    return name;
  } catch (err) {
    const why = (err as Error).message;
    throw new Error(why.includes(`missing OID ${WORKFLOW_SHA_OID.join(".")}`) ? `the signature is refused: it was not made in a run on revision ${commit}` : `the signature is refused: ${why}`);
  }
}
