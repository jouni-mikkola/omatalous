/**
 * Checks an OpenSSH file signature (`ssh-keygen -Y sign`, the SSHSIG format of OpenSSH's PROTOCOL.sshsig) against a
 * signers file, as `ssh-keygen -Y verify -f <signers> -I <identity> -n <namespace>` does, without running ssh-keygen:
 * a Windows computer may not have it, and the image no longer carries it.
 *
 * It knows less than ssh-keygen, and refuses what it does not know:
 * - Ed25519 keys only, no certificates.
 * - A signers line is `<identity> namespaces="<namespace>" ssh-ed25519 <key>`. The identity and the namespace are
 *   compared as written: a line with a wildcard, a negation, no `namespaces` option or any other option trusts nothing.
 */
import { createHash, createPublicKey, verify } from "node:crypto";

const BEGIN = "-----BEGIN SSH SIGNATURE-----";
const END = "-----END SSH SIGNATURE-----";
const MAGIC = Buffer.from("SSHSIG");
const KEY_TYPE = "ssh-ed25519";
const HASHES = new Set(["sha256", "sha512"]);
/** The fixed start of an Ed25519 public key in the form node:crypto reads (SubjectPublicKeyInfo); the 32 bytes of the key follow. */
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");

class Malformed extends Error {}

/** Reads the length-prefixed fields of the SSH wire format. */
class Reader {
  private at = 0;
  constructor(private readonly data: Buffer) {}

  bytes(n: number): Buffer {
    if (n < 0 || this.at + n > this.data.length) throw new Malformed();
    const out = this.data.subarray(this.at, this.at + n);
    this.at += n;
    return out;
  }

  uint32(): number {
    return this.bytes(4).readUInt32BE(0);
  }

  string(): Buffer {
    return this.bytes(this.uint32());
  }

  end(): void {
    if (this.at !== this.data.length) throw new Malformed();
  }
}

function field(data: Buffer | string): Buffer {
  const body = typeof data === "string" ? Buffer.from(data) : data;
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  return Buffer.concat([length, body]);
}

/** `ssh-ed25519` followed by the 32 bytes of the key, or the 64 of the signature; anything else throws. */
function ed25519Part(blob: Buffer, size: number): Buffer {
  const r = new Reader(blob);
  if (r.string().toString("latin1") !== KEY_TYPE) throw new Malformed();
  const part = r.string();
  r.end();
  if (part.length !== size) throw new Malformed();
  return part;
}

interface Signature {
  /** The key blob as it stands in the signature and in a signers line. */
  keyBlob: Buffer;
  key: Buffer;
  namespace: string;
  reserved: Buffer;
  hash: string;
  signature: Buffer;
}

function parseSignature(armored: Buffer): Signature {
  const text = armored.toString("latin1").trim();
  if (!text.startsWith(BEGIN) || !text.endsWith(END)) throw new Malformed();
  const body = text.slice(BEGIN.length, -END.length).replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body)) throw new Malformed();
  const r = new Reader(Buffer.from(body, "base64"));
  if (!r.bytes(MAGIC.length).equals(MAGIC) || r.uint32() !== 1) throw new Malformed();
  const keyBlob = r.string();
  const namespace = r.string().toString("utf8");
  const reserved = r.string();
  const hash = r.string().toString("latin1");
  const signature = ed25519Part(r.string(), 64);
  r.end();
  if (!HASHES.has(hash)) throw new Malformed();
  return { keyBlob, key: ed25519Part(keyBlob, 32), namespace, reserved, hash, signature };
}

/**
 * The key blobs a signers file trusts for one identity and one namespace. Each line is
 * `<identity> namespaces="<namespace>" ssh-ed25519 <base64 key>`, with an optional comment after the key.
 */
export function trustedKeys(signers: string, identity: string, namespace: string): Buffer[] {
  const keys: Buffer[] = [];
  for (const raw of signers.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [principal, option, type, key] = line.split(/[ \t]+/);
    if (principal !== identity || option !== `namespaces="${namespace}"` || type !== KEY_TYPE || !key || !/^[A-Za-z0-9+/]+={0,2}$/.test(key)) continue;
    const blob = Buffer.from(key, "base64");
    try {
      ed25519Part(blob, 32);
    } catch {
      continue;
    }
    keys.push(blob);
  }
  return keys;
}

/**
 * True only when `armored` is a signature over `message` for `namespace`, made by a key the signers file trusts for
 * `identity` and that namespace. Never throws.
 */
export function verifySshSignature(message: Buffer, armored: Buffer, signers: string, identity: string, namespace: string): boolean {
  try {
    const sig = parseSignature(armored);
    if (sig.namespace !== namespace) return false;
    if (!trustedKeys(signers, identity, namespace).some((blob) => blob.equals(sig.keyBlob))) return false;
    // what the key signed: not the file, but the namespace and the file's hash under the format's own heading
    const signed = Buffer.concat([MAGIC, field(sig.namespace), field(sig.reserved), field(sig.hash), field(createHash(sig.hash).update(message).digest())]);
    const key = createPublicKey({ key: Buffer.concat([ED25519_SPKI, sig.key]), format: "der", type: "spki" });
    return verify(null, signed, key, sig.signature);
  } catch {
    return false;
  }
}
