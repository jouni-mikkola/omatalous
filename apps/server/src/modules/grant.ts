/**
 * The household's access to the public module releases (docs/MODULES.md, "Access by request"). A release file is
 * encrypted with a key of its own version, and that key is wrapped to each approved household's X25519 key. Encryption
 * decides who may read a bundle; what may run is still decided by the signature (bundle.ts). The release tooling of the
 * module repository imports this file, so both ends share one format.
 *
 * Wrapped key: ephemeral public key (32) | nonce (12) | AES-256-GCM of the version key (32) | tag (16), base64url.
 * Encrypted bundle: nonce (12) | ciphertext | tag (16).
 */
import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes } from "node:crypto";
import { UserError } from "../platform/errors.ts";

/** The public repository whose releases carry the encrypted bundles. A name only; what opens a file is the household's key. */
export const PUBLIC_RELEASES = "jouni-mikkola/omatalous-modules";

/** The household's key pair: `privateKey` is PKCS#8 DER in base64, `publicKey` the raw 32 bytes in base64url. */
export interface HouseholdKey {
  privateKey: string;
  publicKey: string;
}

const NONCE = 12;
const TAG = 16;
const VERSION_KEY_BYTES = 32;
const PREFIX = "omr1.";
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const LABEL = /^[\p{L}\p{N} .,'-]{1,40}$/u;
const REQUEST_REFUSED = "Pyyntö ei kelpaa.";

const rawPublic = (key: import("node:crypto").KeyObject): Buffer => Buffer.from(key.export({ format: "jwk" }).x!, "base64url");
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

/** The public key and label of a request text, or a UserError. The label is a household's own name for itself, shown to the approver. */
export function parseRequestText(input: string): { publicKey: string; label: string | null } {
  const text = input.trim();
  if (text.length > 512 || !text.startsWith(PREFIX) || !BASE64URL.test(text.slice(PREFIX.length))) throw new UserError(REQUEST_REFUSED);
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(text.slice(PREFIX.length), "base64url").toString("utf8"));
  } catch {
    throw new UserError(REQUEST_REFUSED);
  }
  const o = parsed as Record<string, unknown> | null;
  if (typeof o !== "object" || o === null || Array.isArray(o)) throw new UserError(REQUEST_REFUSED);
  const keys = Object.keys(o).sort().join();
  if (keys !== "key" && keys !== "key,label") throw new UserError(REQUEST_REFUSED);
  if (typeof o.key !== "string" || !BASE64URL.test(o.key) || Buffer.from(o.key, "base64url").length !== 32) throw new UserError(REQUEST_REFUSED);
  if (o.label !== undefined && (typeof o.label !== "string" || !LABEL.test(o.label))) throw new UserError(REQUEST_REFUSED);
  return { publicKey: o.key, label: (o.label as string | undefined) ?? null };
}

/** A label a household may give itself, or null for none; anything else is a UserError. */
export function parseLabel(input: unknown): string | null {
  if (input === undefined || input === null || input === "") return null;
  if (typeof input !== "string" || !LABEL.test(input.trim())) throw new UserError("Nimi saa olla enintään 40 kirjainta tai numeroa.");
  return input.trim();
}

export const newVersionKey = (): Buffer => randomBytes(VERSION_KEY_BYTES);

function wrapKey(shared: Buffer, ephemeral: Buffer, recipient: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", shared, Buffer.concat([ephemeral, recipient]), "omatalous-module-key", 32));
}

/** `versionKey` wrapped so that only the holder of `publicKey`'s private half opens it. */
export function wrapVersionKey(versionKey: Buffer, publicKey: string): string {
  const recipient = Buffer.from(publicKey, "base64url");
  const eph = generateKeyPairSync("x25519");
  const ephRaw = rawPublic(eph.publicKey);
  const shared = diffieHellman({ privateKey: eph.privateKey, publicKey: publicFromRaw(recipient) });
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", wrapKey(shared, ephRaw, recipient), nonce);
  cipher.setAAD(Buffer.from("omatalous-module-wrap"));
  const sealed = Buffer.concat([cipher.update(versionKey), cipher.final()]);
  return Buffer.concat([ephRaw, nonce, sealed, cipher.getAuthTag()]).toString("base64url");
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
    const decipher = createDecipheriv("aes-256-gcm", wrapKey(shared, Buffer.from(ephRaw), Buffer.from(key.publicKey, "base64url")), nonce);
    decipher.setAAD(Buffer.from("omatalous-module-wrap"));
    decipher.setAuthTag(bytes.subarray(bytes.length - TAG));
    return Buffer.concat([decipher.update(sealed), decipher.final()]);
  } catch {
    return null;
  }
}

/** The release file: the tar encrypted under the version key. The version is bound in, so a file cannot pass for another version. */
export function encryptBundle(tar: Buffer, versionKey: Buffer, version: string): Buffer {
  const nonce = randomBytes(NONCE);
  const cipher = createCipheriv("aes-256-gcm", versionKey, nonce);
  cipher.setAAD(Buffer.from(`omatalous-module:${version}`));
  return Buffer.concat([nonce, cipher.update(tar), cipher.final(), cipher.getAuthTag()]);
}

/** The tar inside a release file, or null when the key or the version does not fit it. */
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
