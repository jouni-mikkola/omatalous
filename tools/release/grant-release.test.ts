/** The household's side (modules/grant.ts) opens what the producing side (grant-release.ts) makes, and nothing else. */
import { describe, expect, it } from "vitest";
import { decryptBundle, newHouseholdKey, requestText, unwrapVersionKey } from "../../apps/server/src/modules/grant.ts";
import { encryptBundle, newVersionKey, parseRequestText, wrapVersionKey } from "./grant-release.ts";

describe("module release encryption", () => {
  it("round trips a wrapped key and an encrypted bundle, and refuses another key, another version and a damaged file", () => {
    const mine = newHouseholdKey();
    const versionKey = newVersionKey();
    const wrapped = wrapVersionKey(versionKey, mine.publicKey);
    expect(unwrapVersionKey(wrapped, mine)?.equals(versionKey)).toBe(true);
    expect(unwrapVersionKey(wrapped, newHouseholdKey())).toBeNull();
    const enc = encryptBundle(Buffer.from("tar"), versionKey, "1.2.0");
    expect(decryptBundle(enc, versionKey, "1.2.0")?.toString()).toBe("tar");
    expect(decryptBundle(enc, versionKey, "1.2.1")).toBeNull();
    enc[enc.length - 1]! ^= 1;
    expect(decryptBundle(enc, versionKey, "1.2.0")).toBeNull();
  });

  it("reads a request text and refuses a cut or malformed one", () => {
    const { publicKey } = newHouseholdKey();
    const text = requestText(publicKey, "Esimerkki");
    expect(parseRequestText(text)).toEqual({ publicKey, label: "Esimerkki" });
    expect(parseRequestText(requestText(publicKey))).toEqual({ publicKey, label: null });
    expect(() => parseRequestText(text.slice(0, -4))).toThrow();
    expect(() => parseRequestText(requestText(Buffer.alloc(8).toString("base64url")))).toThrow();
  });
});
