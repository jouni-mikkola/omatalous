/** The log line of a fault: the name, a message only where it is written to be read, never a cause or a field. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { logFault, UpstreamError, UserError } from "../src/platform/errors.ts";

function printed(run: () => void): string {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  run();
  const text = spy.mock.calls.flat().map(String).join(" ");
  spy.mockRestore();
  return text;
}

describe("logFault", () => {
  afterEach(() => vi.restoreAllMocks());

  it("prints neither the cause nor a body field of an error", () => {
    const err = Object.assign(new Error("fetch failed", { cause: new Error("secret-cause") }), { body: "secret-body" });
    const text = printed(() => logFault("sync 1234abcd:", err));
    expect(text).toBe("sync 1234abcd: Error");
  });

  it("prints the message of a refusal and of an upstream fault", () => {
    expect(printed(() => logFault("x", new UserError("plain words")))).toBe("x UserError: plain words");
    expect(printed(() => logFault("x", new UpstreamError("bank answered 500 on /accounts", "later")))).toBe("x Error: bank answered 500 on /accounts");
  });

  it("prints the stack only when asked", () => {
    const err = new Error("boom");
    expect(printed(() => logFault("x", err))).not.toContain("at ");
    expect(printed(() => logFault("x", err, true))).toContain("at ");
  });

  it("does not print a value that is not an error", () => {
    expect(printed(() => logFault("x", { token: "secret-token" }))).toBe("x [non-error]");
  });
});
