/**
 * The household's side of access to the public module releases (docs/MODULES.md, "Access by request"). A release file is
 * encrypted with a key of its own version, and that key is wrapped to each approved household's X25519 key. Encryption
 * decides who may read a bundle; what may run is still decided by the signature (bundle.ts). The producing side lives in
 * tools/release/grant-release.ts and a test holds the two to one format.
 *
 * Wrapped key: ephemeral public key (32) | nonce (12) | AES-256-GCM of the version key (32) | tag (16), base64url.
 * Encrypted bundle: nonce (12) | ciphertext | tag (16).
 */
import { createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, type KeyObject } from "node:crypto";
import { UserError } from "../platform/errors.ts";

/** The household's key pair: `privateKey` is PKCS#8 DER in base64, `publicKey` the raw 32 bytes in base64url. */
export interface HouseholdKey {
  privateKey: string;
  publicKey: string;
}

const NONCE = 12;
const TAG = 16;
const VERSION_KEY_BYTES = 32;
const PREFIX = "omr1.";
const LABEL = /^[\p{L}\p{N} .,'-]{1,40}$/u;

const rawPublic = (key: KeyObject): Buffer => Buffer.from(key.export({ format: "jwk" }).x!, "base64url");
const publicFromRaw = (raw: Buffer) => createPublicKey({ key: { kty: "OKP", crv: "X25519", x: raw.toString("base64url") }, format: "jwk" });

/** A new key pair for a household. */
export function newHouseholdKey(): HouseholdKey {
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  return { privateKey: privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"), publicKey: rawPublic(publicKey).toString("base64url") };
}

/** The id the release tooling lists a household under: 16 hex digits of the hash of its public key. */
export const householdId = (publicKey: string): string => createHash("sha256").update(Buffer.from(publicKey, "base64url")).digest("hex").slice(0, 16);

/** The text the household sends to whoever approves it: `omr1.<base64url of {"key","label"?}>`. It holds no secret. */
export function requestText(publicKey: string, label?: string): string {
  return PREFIX + Buffer.from(JSON.stringify(label ? { key: publicKey, label } : { key: publicKey })).toString("base64url");
}

/** A label a household may give itself, or null for none; anything else is a UserError. */
export function parseLabel(input: unknown): string | null {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "string" || !LABEL.test(input.trim())) throw new UserError("Nimi saa olla enintään 40 kirjainta tai numeroa.");
  return input.trim();
}

/** The version key a household's wrapped entry holds, or null when it is not for this key or is damaged. */
export function unwrapVersionKey(wrapped: string, key: HouseholdKey): Buffer | null {
  try {
    const bytes = Buffer.from(wrapped, "base64url");
    if (bytes.length !== 32 + NONCE + VERSION_KEY_BYTES + TAG) return null;
    const ephRaw = bytes.subarray(0, 32);
    const nonce = bytes.subarray(32, 32 + NONCE);
    const sealed = bytes.subarray(32 + NONCE, bytes.length - TAG);
    const privateKey = createPrivateKey({ key: Buffer.from(key.privateKey, "base64"), format: "der", type: "pkcs8" });
    const shared = diffieHellman({ privateKey, publicKey: publicFromRaw(ephRaw) });
    const wrapKey = Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephRaw, Buffer.from(key.publicKey, "base64url")]), "omatalous-module-key", 32));
    const decipher = createDecipheriv("aes-256-gcm", wrapKey, nonce);
    decipher.setAAD(Buffer.from("omatalous-module-wrap"));
    decipher.setAuthTag(bytes.subarray(bytes.length - TAG));
    return Buffer.concat([decipher.update(sealed), decipher.final()]);
  } catch {
    return null;
  }
}

/** The tar inside a release file, or null when the key or the version does not fit it. The version is bound in, so a file cannot pass for another version. */
export function decryptBundle(file: Buffer, versionKey: Buffer, version: string): Buffer | null {
  try {
    if (file.length < NONCE + TAG) return null;
    const decipher = createDecipheriv("aes-256-gcm", versionKey, file.subarray(0, NONCE));
    decipher.setAAD(Buffer.from(`omatalous-module:${version}`));
    decipher.setAuthTag(file.subarray(file.length - TAG));
    return Buffer.concat([decipher.update(file.subarray(NONCE, file.length - TAG)), decipher.final()]);
  } catch {
    return null;
  }
}
