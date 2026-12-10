/**
 * The producing side of the module releases (docs/MODULES.md, "Access by request"): what the module repository's release
 * tooling imports to encrypt a bundle, wrap its key for each approved household and read a household's request. The
 * household's side is apps/server/src/modules/grant.ts; grant-release.test.ts holds the two to one format.
 */
import { createCipheriv, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { parseLabel } from "../../apps/server/src/modules/grant.ts";

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** A random key for one version of the bundle. */
export const newVersionKey = (): Buffer => randomBytes(32);

/** The public key and label of a request text, or an Error. */
export function parseRequestText(input: string): { publicKey: string; label: string | null } {
  const text = input.trim();
  const bad = new Error("the request is not valid");
  if (text.length > 512 || !text.startsWith("omr1.") || !BASE64URL.test(text.slice(5))) throw bad;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(Buffer.from(text.slice(5), "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    throw bad;
  }
  const keys = Object.keys(o ?? {}).sort().join();
  if (typeof o !== "object" || o === null || Array.isArray(o) || (keys !== "key" && keys !== "key,label")) throw bad;
  if (typeof o.key !== "string" || !BASE64URL.test(o.key) || Buffer.from(o.key, "base64url").length !== 32) throw bad;
  const label = parseLabel(o.label);
  if (label === undefined) throw bad;
  return { publicKey: o.key, label };
}

/** `versionKey` wrapped so that only the holder of `publicKey`'s private half opens it. */
export function wrapVersionKey(versionKey: Buffer, publicKey: string): string {
  const recipient = Buffer.from(publicKey, "base64url");
  const eph = generateKeyPairSync("x25519");
  const ephRaw = Buffer.from(eph.publicKey.export({ format: "jwk" }).x!, "base64url");
  const theirs = createPublicKey({ key: { kty: "OKP", crv: "X25519", x: publicKey }, format: "jwk" });
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: theirs });
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephRaw, recipient]), "omatalous-module-key", 32)), nonce);
  cipher.setAAD(Buffer.from("omatalous-module-wrap"));
  const sealed = Buffer.concat([cipher.update(versionKey), cipher.final()]);
  return Buffer.concat([ephRaw, nonce, sealed, cipher.getAuthTag()]).toString("base64url");
}

/** The release file: the tar encrypted under the version key, the version bound in. */
export function encryptBundle(tar: Buffer, versionKey: Buffer, version: string): Buffer {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", versionKey, nonce);
  cipher.setAAD(Buffer.from(`omatalous-module:${version}`));
  return Buffer.concat([nonce, cipher.update(tar), cipher.final(), cipher.getAuthTag()]);
}
