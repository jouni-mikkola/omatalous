/**
 * The check of an OpenSSH file signature without ssh-keygen (src/modules/sshsig.ts). The signatures here are made by
 * the real `ssh-keygen -Y sign`, and what the check accepts `ssh-keygen -Y verify` accepts too: it knows less than
 * ssh-keygen and is never more willing.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { verifySshSignature } from "../src/modules/sshsig.ts";
import { scratchDir } from "./helpers.ts";

const NS = "omatalous-module";
const MESSAGE = Buffer.from("the bytes of a bundle\n".repeat(500));

let work: string;
let signers: string;
let line: string;
let otherLine: string;

function keygen(name: string, type = "ed25519"): string {
  const path = join(work, name);
  execFileSync("ssh-keygen", ["-q", "-t", type, ...(type === "rsa" ? ["-b", "2048"] : []), "-N", "", "-C", "", "-f", path]);
  return path;
}
const publicKey = (key: string): string => readFileSync(`${key}.pub`, "utf8").trim().split(" ").slice(0, 2).join(" ");

function sign(key: string, namespace = NS, more: string[] = [], message = MESSAGE): Buffer {
  const file = join(work, `message-${Math.random().toString(36).slice(2)}`);
  writeFileSync(file, message);
  execFileSync("ssh-keygen", ["-q", "-Y", "sign", "-f", key, "-n", namespace, ...more, file], { stdio: "ignore" });
  return readFileSync(`${file}.sig`);
}

/** What ssh-keygen itself answers for the same question. */
function sshKeygenAccepts(signature: Buffer, signersText: string, message = MESSAGE, identity = NS, namespace = NS): boolean {
  const id = Math.random().toString(36).slice(2);
  const signersFile = join(work, `signers-${id}`);
  const sigFile = join(work, `sig-${id}`);
  writeFileSync(signersFile, signersText);
  writeFileSync(sigFile, signature);
  return spawnSync("ssh-keygen", ["-Y", "verify", "-f", signersFile, "-I", identity, "-n", namespace, "-s", sigFile], { input: message, stdio: ["pipe", "ignore", "ignore"] }).status === 0;
}

/** The fields inside an armored signature, to change one. */
function unarmor(signature: Buffer): Buffer {
  return Buffer.from(signature.toString("latin1").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""), "base64");
}
function armor(blob: Buffer): Buffer {
  return Buffer.from(`-----BEGIN SSH SIGNATURE-----\n${blob.toString("base64").replace(/(.{70})/g, "$1\n")}\n-----END SSH SIGNATURE-----\n`);
}

let key: string;
let other: string;
let good: Buffer;

beforeAll(() => {
  work = scratchDir("talous-sshsig-");
  key = keygen("key");
  other = keygen("other");
  line = `${NS} namespaces="${NS}" ${publicKey(key)}`;
  otherLine = `${NS} namespaces="${NS}" ${publicKey(other)}`;
  signers = `# the keys\n${line}\n`;
  good = sign(key);
});
afterAll(() => rmSync(work, { recursive: true, force: true }));

describe("a signature made by ssh-keygen", () => {
  it("is accepted for the key, the identity and the namespace of the signers file, as ssh-keygen accepts it", () => {
    expect(verifySshSignature(MESSAGE, good, signers, NS, NS)).toBe(true);
    expect(sshKeygenAccepts(good, signers)).toBe(true);
    // the other hash of the format
    const sha256 = sign(key, NS, ["-O", "hashalg=sha256"]);
    expect(verifySshSignature(MESSAGE, sha256, signers, NS, NS)).toBe(true);
    // a second key line, a comment after a key, Windows line ends, an empty file to sign
    expect(verifySshSignature(MESSAGE, good, `${otherLine}\r\n${line} release key 2026\r\n`, NS, NS)).toBe(true);
    expect(sshKeygenAccepts(good, `${otherLine}\n${line} release key 2026\n`)).toBe(true);
    const empty = sign(key, NS, [], Buffer.alloc(0));
    expect(verifySshSignature(Buffer.alloc(0), empty, signers, NS, NS)).toBe(true);
  });

  it("is refused for another key, a changed file, another namespace and another identity", () => {
    expect(verifySshSignature(MESSAGE, sign(other), signers, NS, NS)).toBe(false);
    const changed = Buffer.from(MESSAGE);
    changed[100] = changed[100]! ^ 1;
    expect(verifySshSignature(changed, good, signers, NS, NS)).toBe(false);
    expect(verifySshSignature(MESSAGE.subarray(0, -1), good, signers, NS, NS)).toBe(false);
    // signed for another use of the same key
    const elsewhere = sign(key, "git");
    expect(verifySshSignature(MESSAGE, elsewhere, signers, NS, NS)).toBe(false);
    expect(verifySshSignature(MESSAGE, elsewhere, `${NS} namespaces="git" ${publicKey(key)}\n`, NS, NS)).toBe(false);
    expect(verifySshSignature(MESSAGE, good, signers, NS, "git")).toBe(false);
    expect(verifySshSignature(MESSAGE, good, signers, "someone-else", NS)).toBe(false);
    expect(verifySshSignature(MESSAGE, good, "", NS, NS)).toBe(false);
  });

  it("is refused when the namespace inside it was rewritten: the key signed the namespace too", () => {
    const blob = unarmor(sign(key, "omatalous-modulf"));
    const at = blob.indexOf("omatalous-modulf");
    expect(at).toBeGreaterThan(0);
    blob.write(NS, at, "latin1");
    expect(verifySshSignature(MESSAGE, armor(blob), signers, NS, NS)).toBe(false);
  });

  it("is refused by a key of a kind the check does not know", () => {
    const rsa = keygen("rsa", "rsa");
    const rsaSigners = `${NS} namespaces="${NS}" ${publicKey(rsa)}\n`;
    const signature = sign(rsa);
    expect(sshKeygenAccepts(signature, rsaSigners)).toBe(true);
    expect(verifySshSignature(MESSAGE, signature, rsaSigners, NS, NS)).toBe(false);
  });

  it("is refused when it is cut, padded, not a signature or not armored", () => {
    const blob = unarmor(good);
    const cases: Buffer[] = [
      Buffer.alloc(0),
      Buffer.from("not a signature"),
      blob,
      good.subarray(0, good.length - 40),
      armor(blob.subarray(0, blob.length - 1)),
      armor(Buffer.concat([blob, Buffer.from([0])])),
      armor(Buffer.concat([Buffer.from("SSHSIH"), blob.subarray(6)])),
      // version 2
      armor(Buffer.concat([blob.subarray(0, 6), Buffer.from([0, 0, 0, 2]), blob.subarray(10)])),
      // a length that points past the end
      armor(Buffer.concat([blob.subarray(0, 10), Buffer.from([0xff, 0xff, 0xff, 0xff]), blob.subarray(14)])),
      Buffer.from(good.toString("latin1").replace("BEGIN SSH SIGNATURE", "BEGIN PGP SIGNATURE")),
    ];
    for (const [i, signature] of cases.entries()) expect(verifySshSignature(MESSAGE, signature, signers, NS, NS), `case ${i}`).toBe(false);
    // one changed byte anywhere in the signature's own bytes
    for (const at of [blob.length - 1, blob.length - 40, blob.length - 64]) {
      const bent = Buffer.from(blob);
      bent[at] = bent[at]! ^ 0x80;
      expect(verifySshSignature(MESSAGE, armor(bent), signers, NS, NS), `byte ${at}`).toBe(false);
    }
  });
});

describe("the signers file", () => {
  it("trusts a line only in the one form the docs give", () => {
    const k = publicKey(key);
    const refused = [
      // no namespaces option: ssh-keygen would take the key for any use
      `${NS} ${k}`,
      `* namespaces="${NS}" ${k}`,
      `omatalous-* namespaces="${NS}" ${k}`,
      `${NS},someone namespaces="${NS}" ${k}`,
      `!${NS} namespaces="${NS}" ${k}`,
      `${NS} namespaces="*" ${k}`,
      `${NS} namespaces="${NS},git" ${k}`,
      `${NS} namespaces="${NS}",valid-before="20300101" ${k}`,
      `${NS} cert-authority,namespaces="${NS}" ${k}`,
      `${NS} namespaces="${NS}" ssh-ed25519 not-base64!`,
      `${NS} namespaces="${NS}" ssh-ed25519 ${Buffer.from("short").toString("base64")}`,
      `# ${NS} namespaces="${NS}" ${k}`,
      `someone-else namespaces="${NS}" ${k}`,
    ];
    for (const text of refused) expect(verifySshSignature(MESSAGE, good, `${text}\n`, NS, NS), text).toBe(false);
    expect(verifySshSignature(MESSAGE, good, `${refused.join("\n")}\n`, NS, NS)).toBe(false);
    // the same lines do not hide a good one among them
    expect(verifySshSignature(MESSAGE, good, `${refused.join("\n")}\n\n  ${line}  \n`, NS, NS)).toBe(true);
  });

  it("the file of this repository is in that form: every line that is not a comment is one Ed25519 key for the module namespace", () => {
    const text = readFileSync(new URL("../../../release/module_signers", import.meta.url), "utf8");
    const lines = text.split("\n").filter((l) => l.trim() && !l.startsWith("#"));
    // 68 characters: the base64 of `ssh-ed25519` and a 32-byte key
    for (const l of lines) expect(l).toMatch(/^omatalous-module namespaces="omatalous-module" ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAI[A-Za-z0-9+/]{43}$/);
  });
});
