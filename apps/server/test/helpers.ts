import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { vi } from "vitest";
import { tempDir } from "../../../tools/lib/tmp-kit.ts";
import { type AppDeps, createApp } from "../src/app.ts";
import { loadConfig } from "../src/platform/config.ts";
import { openDatabase } from "../src/db/open.ts";
import type { Db } from "../src/db/types.ts";

/**
 * Where a household's database file lives in a test. The server commits with synchronous = FULL, so every write waits
 * for the disk to confirm it: a household of a few hundred writes took ~100 ms of waiting alone and many seconds when
 * another job was writing (the 5 s limit of a test then ran out). Memory has nothing to confirm; a test about a write
 * surviving a power loss, a full disk or a folder's permissions makes its folder in tmpdir() itself. Windows has no
 * such folder: the Windows job of full.yml puts TEMP on the runner's faster drive for the tests.
 */
const SCRATCH = existsSync("/dev/shm") ? "/dev/shm" : tmpdir();
/** A new empty folder in memory-backed storage; the file's last test removes it (memory is not cleaned by the system). */
export function scratchDir(prefix: string): string {
  return tempDir(prefix, SCRATCH);
}

export const NOW = new Date("2026-10-09T10:00:00Z");
export const SETUP_CODE = "test-setup-code-0001";

export async function waitFor(check: () => Promise<boolean>, timeoutMs = 10_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > until) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}

/** A browser-like client: keeps the session cookie and sends the CSRF header. */
export interface Client {
  call(method: string, path: string, payload?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: any; res: Response }>;
  cookie: string;
}

/** Register lookups are off unless a test turns them on with a fake register, so imports never reach the network. */
export async function setupApp(env: Record<string, string> = {}, fetchMock?: typeof fetch, deps: Partial<AppDeps> = {}) {
  const { db } = await openDatabase(":memory:");
  const config = loadConfig({
    // fast hashing in tests; production uses 19 MiB and 2 passes
    PASSWORD_MEMORY_KIB: "8",
    PASSWORD_PASSES: "1",
    APP_SECRET: "test-secret-that-is-long-enough-0123456789",
    SETUP_CODE,
    APP_BASE_URL: "http://localhost:8080",
    INDUSTRY_LOOKUP: "false",
    REFERENCE_RATES: "false",
    ...env,
  });
  const app = createApp({ db, config, now: () => NOW, fetch: fetchMock, ...deps });

  const client = (): Client => {
    const c: Client = {
      cookie: "",
      async call(method, path, payload, headers = {}) {
        const res = await app.request(`http://localhost:8080${path}`, {
          method,
          headers: { "Content-Type": "application/json", "X-Requested-With": "fetch", ...(c.cookie ? { Cookie: c.cookie } : {}), ...headers },
          body: payload === undefined ? undefined : JSON.stringify(payload),
        });
        const setCookie = res.headers.get("set-cookie");
        if (setCookie) c.cookie = setCookie.split(";")[0]!.endsWith("=") ? "" : setCookie.split(";")[0]!;
        // response bodies are asserted field by field, so `any` is fine in this helper
        const body: any = res.headers.get("content-type")?.includes("json") ? await res.json() : await res.text();
        return { status: res.status, body, res };
      },
    };
    return c;
  };

  const admin = client();
  const setup = await admin.call("POST", "/api/auth/setup", { code: SETUP_CODE, username: "aino", displayName: "Aino", password: "aino-salasana-123" });
  if (setup.status !== 200) throw new Error(`setup failed: ${JSON.stringify(setup.body)}`);

  /** Adds a household member through the admin API and signs them in with a changed password. */
  async function member(username: string, displayName = username) {
    const created = await admin.call("POST", "/api/users", { username, displayName });
    const m = client();
    await m.call("POST", "/api/auth/login", { username, password: created.body.temporaryPassword });
    await m.call("POST", "/api/auth/first-password", { next: `${username}-uusi-salasana` });
    return Object.assign(m, { id: created.body.user.id as string });
  }

  return { app, db, s: app.services, admin, adminId: setup.body.user.id as string, client, member };
}

/** The database statements made while `work` runs: one for each query or write, and each statement of a transaction. */
export async function statementsOf(db: Db, work: () => Promise<unknown>): Promise<number> {
  let n = 0;
  const spies = ((["all", "first", "run"] as const).map((method) => {
    const original = db[method].bind(db) as (...args: unknown[]) => unknown;
    return vi.spyOn(db, method).mockImplementation(((...args: unknown[]) => (n++, original(...args))) as never);
  })) as { mockRestore(): void }[];
  for (const method of ["readMany", "batch"] as const) {
    const original = db[method].bind(db) as (statements: unknown[]) => unknown;
    spies.push(vi.spyOn(db, method).mockImplementation(((statements: unknown[]) => ((n += statements.length), original(statements))) as never));
  }
  try {
    await work();
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
  return n;
}

/** The signed-in user's checking account as /api/meta lists it (the demo data has one). */
export async function checkingAccount(c: Client): Promise<{ id: string; [field: string]: any }> {
  const account = (await c.call("GET", "/api/meta")).body.accounts.find((a: { type: string }) => a.type === "checking");
  if (!account) throw new Error("no checking account in /api/meta");
  return account;
}
