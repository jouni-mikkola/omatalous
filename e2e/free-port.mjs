/**
 * A port the system picked is free only until something else takes it: a parallel run's server, the fake bank or a
 * browser can bind it between the pick and the child's own bind. So a start that finds the port taken picks another
 * and starts again.
 */
import { createServer } from "node:net";

/** The start failed because the port it was given was already in use. */
export class PortTakenError extends Error {
  constructor(port, detail = "") {
    super(`port ${port} is taken${detail ? `\n${detail}` : ""}`);
    this.name = "PortTakenError";
  }
}

/** A port nothing listens on at this moment. */
export function freePort() {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.once("error", fail);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => ok(port));
    });
  });
}

/**
 * Runs `attempt(port)` on a free port. An attempt that throws `PortTakenError` is run again on a new port, up to `tries`
 * times in all; any other error ends it at once. `pick` is the port source (tests give it a taken one first).
 * @template T
 * @param {(port: number) => Promise<T>} attempt
 * @param {{ tries?: number, pick?: () => Promise<number> }} [options]
 * @returns {Promise<T>}
 */
export async function onFreePort(attempt, { tries = 3, pick = freePort } = {}) {
  for (let n = 1; ; n++) {
    const port = await pick();
    try {
      return await attempt(port);
    } catch (err) {
      if (!(err instanceof PortTakenError) || n >= tries) throw err;
    }
  }
}
