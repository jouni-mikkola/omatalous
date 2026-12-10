import { spawn } from "node:child_process";
import { createServer, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { freePort, onFreePort, PortTakenError } from "../e2e/free-port.mjs";

const BIND = 'require("node:net").createServer().once("error",(e)=>{console.error(e.code);process.exit(1)}).listen(Number(process.argv[1]),"127.0.0.1",()=>process.exit(0))';

/** A child that binds the port like the server does: exit 0 when it can, 1 with the error code when it cannot. */
function bindInChild(port: number): Promise<void> {
  return new Promise((ok, fail) => {
    let err = "";
    const child = spawn(process.execPath, ["-e", BIND, String(port)], { stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", (d) => (err += d));
    child.on("exit", (code) => (code === 0 ? ok() : fail(err.includes("EADDRINUSE") ? new PortTakenError(port) : new Error(err))));
  });
}

let holder: Server | undefined;
afterEach(() => holder?.close());

describe("onFreePort", () => {
  it("starts again on a new port when the first one was taken in between", async () => {
    const taken = await freePort();
    holder = createServer();
    await new Promise<void>((done) => holder!.listen(taken, "127.0.0.1", done));
    const picks = [taken];
    const tried: number[] = [];
    const port = await onFreePort(
      async (p: number) => {
        tried.push(p);
        await bindInChild(p);
        return p;
      },
      { pick: async () => picks.shift() ?? (await freePort()) },
    );
    expect(tried[0]).toBe(taken);
    expect(tried).toHaveLength(2);
    expect(port).not.toBe(taken);
  });

  it("gives up after three taken ports and fails at once on any other error", async () => {
    let calls = 0;
    await expect(onFreePort(async (p: number) => (calls++, Promise.reject(new PortTakenError(p))))).rejects.toBeInstanceOf(PortTakenError);
    expect(calls).toBe(3);
    calls = 0;
    await expect(onFreePort(async () => (calls++, Promise.reject(new Error("boom"))))).rejects.toThrow("boom");
    expect(calls).toBe(1);
  });
});
