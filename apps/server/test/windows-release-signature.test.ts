import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { RELEASE_SIGNER, type SignerIdentity, trustedRootFrom, verifyReleaseFile } from "../src/windows/release-signature.ts";

// a file signed keylessly by a GitHub workflow of another project (fixtures/sigstore/README.md)
const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures/sigstore", name));
const file = fixture("a.txt");
const bundle = Buffer.from(fixture("bundle.sigstore.json.b64").toString("ascii"), "base64").toString("utf8");
const root = trustedRootFrom(fixture("trusted_root.json").toString("utf8"));
const COMMIT = "c7b3dfb335f051e1c86bda4c716fac97df62ad81";
const BEACON = "https://github.com/sigstore-conformance/extremely-dangerous-public-oidc-beacon/.github/workflows/extremely-dangerous-oidc-beacon.yml@refs/heads/main";
const escaped = BEACON.replace(/[.\\/]/g, "\\$&");
const beacon: SignerIdentity = { workflow: new RegExp(`^${escaped}$`), issuer: RELEASE_SIGNER.issuer };

describe("the signature of a release file", () => {
  it("is accepted when the named workflow signed these bytes on the named commit", () => {
    expect(verifyReleaseFile(file, bundle, COMMIT, root, beacon)).toBe(BEACON);
  });

  it("is accepted and refused the same way when the log is of the second generation, with a timestamp beside the entry", () => {
    const bundle2 = Buffer.from(fixture("rekor2-bundle.sigstore.json.b64").toString("ascii"), "base64").toString("utf8");
    const root2 = trustedRootFrom(fixture("rekor2-trusted_root.json").toString("utf8"));
    const commit2 = "9739798945b2a848e911bcf1dddb97298cade0b1";
    expect(JSON.parse(bundle2).verificationMaterial.tlogEntries[0].kindVersion.version).toBe("0.0.2");
    expect(verifyReleaseFile(file, bundle2, commit2, root2, beacon)).toBe(BEACON);
    expect(() => verifyReleaseFile(Buffer.concat([file, Buffer.from("x")]), bundle2, commit2, root2, beacon)).toThrow(/the signature is refused/);
    expect(() => verifyReleaseFile(file, bundle2, commit2, root2)).toThrow(/certificate identity error/);
    expect(() => verifyReleaseFile(file, bundle2, COMMIT, root2, beacon)).toThrow(/not made in a run on revision/);
    // the production root does not know the staging log and authority that made this one
    expect(() => verifyReleaseFile(file, bundle2, commit2, root, beacon)).toThrow(/the signature is refused/);
    // without its timestamp nothing says when the signature was made
    const cut = JSON.parse(bundle2) as { verificationMaterial: { timestampVerificationData?: unknown } };
    delete cut.verificationMaterial.timestampVerificationData;
    expect(() => verifyReleaseFile(file, JSON.stringify(cut), commit2, root2, beacon)).toThrow(/the signature/);
  });

  it("is refused when one byte of the file differs", () => {
    const changed = Buffer.from(file);
    changed[10] = (changed[10] ?? 0) ^ 1;
    expect(() => verifyReleaseFile(changed, bundle, COMMIT, root, beacon)).toThrow(/the signature is refused: signature verification failed/);
    expect(() => verifyReleaseFile(Buffer.concat([file, Buffer.from("\n")]), bundle, COMMIT, root, beacon)).toThrow(/the signature is refused/);
    expect(() => verifyReleaseFile(Buffer.alloc(0), bundle, COMMIT, root, beacon)).toThrow(/the signature is refused/);
  });

  it("is refused when another workflow signed: this project's releases take no other project's signature", () => {
    // the default signer is this project's release workflow
    expect(() => verifyReleaseFile(file, bundle, COMMIT, root)).toThrow(/the signature is refused: certificate identity error/);
    // the same workflow file on another branch, in another repository and under a longer name
    for (const other of [BEACON.replace("refs/heads/main", "refs/heads/other"), BEACON.replace("extremely-dangerous-public-oidc-beacon/", "other/"), `${BEACON}x`]) {
      const signer = { workflow: new RegExp(`^${other.replace(/[.\\/]/g, "\\$&")}$`), issuer: RELEASE_SIGNER.issuer };
      expect(() => verifyReleaseFile(file, bundle, COMMIT, root, signer), other).toThrow(/certificate identity error/);
    }
  });

  it("is refused under another issuer and on another commit", () => {
    expect(() => verifyReleaseFile(file, bundle, COMMIT, root, { ...beacon, issuer: "https://accounts.google.com" })).toThrow(/the signature is refused: invalid certificate extension/);
    const other = `${COMMIT.slice(0, 39)}0`;
    expect(() => verifyReleaseFile(file, bundle, other, root, beacon)).toThrow(`the signature is refused: it was not made in a run on revision ${other}`);
    expect(() => verifyReleaseFile(file, bundle, COMMIT.slice(0, 12), root, beacon)).toThrow(/not a full 40-character id/);
    expect(() => verifyReleaseFile(file, bundle, "", root, beacon)).toThrow(/not a full 40-character id/);
  });

  it("is refused when the bundle is changed, cut or not a bundle", () => {
    const parsed = JSON.parse(bundle) as { messageSignature: { signature: string }; verificationMaterial: { tlogEntries: unknown[]; certificate: { rawBytes: string } } };
    const with_ = (change: (b: typeof parsed) => void) => {
      const copy = structuredClone(parsed);
      change(copy);
      return JSON.stringify(copy);
    };
    // a signature of other bytes
    const sig = Buffer.from(parsed.messageSignature.signature, "base64");
    sig[sig.length - 1] = (sig[sig.length - 1] ?? 0) ^ 1;
    expect(() => verifyReleaseFile(file, with_((b) => { b.messageSignature.signature = sig.toString("base64"); }), COMMIT, root, beacon)).toThrow(/the signature is refused/);
    // no entry in the public log
    expect(() => verifyReleaseFile(file, with_((b) => { b.verificationMaterial.tlogEntries = []; }), COMMIT, root, beacon)).toThrow(/the signature/);
    // a certificate that no authority of the root issued
    const cert = Buffer.from(parsed.verificationMaterial.certificate.rawBytes, "base64");
    cert[cert.length - 5] = (cert[cert.length - 5] ?? 0) ^ 1;
    expect(() => verifyReleaseFile(file, with_((b) => { b.verificationMaterial.certificate.rawBytes = cert.toString("base64"); }), COMMIT, root, beacon)).toThrow(/the signature/);
    for (const text of ["", "{}", "not json", bundle.slice(0, 2000)]) expect(() => verifyReleaseFile(file, text, COMMIT, root, beacon), text.slice(0, 10)).toThrow(/not a Sigstore bundle/);
  });

  it("is refused when the root trusts no authority that issued the certificate", () => {
    const empty = JSON.parse(fixture("trusted_root.json").toString("utf8")) as { certificateAuthorities: unknown[] };
    empty.certificateAuthorities = [];
    expect(() => verifyReleaseFile(file, bundle, COMMIT, trustedRootFrom(JSON.stringify(empty)), beacon)).toThrow(/the signature is refused/);
  });

  it("asks for the signer installs on Linux ask for: the pattern and the issuer of scripts/lib/release.sh", () => {
    const sh = readFileSync(join(import.meta.dirname, "../../../scripts/lib/release.sh"), "utf8");
    expect(/^SIGN_IDENTITY_REGEXP='(.*)'$/m.exec(sh)?.[1]).toBe(RELEASE_SIGNER.workflow.source.replaceAll("\\/", "/"));
    expect(/^SIGN_ISSUER='(.*)'$/m.exec(sh)?.[1]).toBe(RELEASE_SIGNER.issuer);
    const base = RELEASE_SIGNER.workflow.source.replaceAll("\\/", "/").replaceAll("\\.", ".").slice(1).split("@")[0] ?? "";
    for (const ref of ["refs/tags/v1.10.0", "refs/heads/main"]) expect(RELEASE_SIGNER.workflow.test(`${base}@${ref}`), ref).toBe(true);
    for (const ref of ["refs/heads/candidate/1.10.0-abc", "refs/tags/v1.10.0-rc1", "refs/pull/1/merge", "refs/heads/main\nx"]) expect(RELEASE_SIGNER.workflow.test(`${base}@${ref}`), ref).toBe(false);
    expect(RELEASE_SIGNER.workflow.test(`${base.replace("github.com", "githubxcom")}@refs/heads/main`)).toBe(false);
  });
});
