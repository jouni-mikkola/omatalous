/**
 * The Windows service as the helper sees it: is it there, stop it, start it, does the app answer. Every program started
 * here is named by its full path under the Windows folder, with fixed arguments and no shell.
 */
import { execFileSync } from "node:child_process";
import { win32 } from "node:path";
import { SERVICE_NAME } from "./layout.ts";

const { join } = win32;

export type Env = Record<string, string | undefined>;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** `sc.exe` answers this when no service has the name. */
const NO_SUCH_SERVICE = 1060;
/** The state numbers of `sc.exe query`. */
const STOPPED = 1;
const RUNNING = 4;

/** What a program may be given beside its arguments: its environment, text for its stdin, and the seconds it may take. */
interface RunOptions {
  env?: Env;
  input?: string;
  seconds?: number;
}

/** Runs a program to its end. The exit code is returned when it is one of `allow`, any other throws with the program's own words. */
export function run(file: string, args: string[], allow: number[] = [], opts: RunOptions = {}): { code: number; out: string } {
  try {
    const out = execFileSync(file, args, {
      encoding: "utf8",
      stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      windowsHide: true,
      env: opts.env,
      input: opts.input,
      timeout: opts.seconds === undefined ? undefined : opts.seconds * 1000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { code: 0, out };
  } catch (err) {
    const e = err as { status?: number | null; stdout?: string; stderr?: string; message: string };
    if (typeof e.status === "number" && allow.includes(e.status)) return { code: e.status, out: e.stdout ?? "" };
    throw new Error(`${win32.basename(file)} ${args[0] ?? ""} failed (${e.status ?? "not started"}): ${(e.stderr || e.stdout || e.message).trim().slice(0, 500)}`);
  }
}

export const system32 = (env: Env, exe: string) => join(env.SystemRoot ?? "C:\\Windows", "System32", exe);

/** The state number of the service, or null when Windows has no such service. */
export function serviceState(env: Env): number | null {
  const r = run(system32(env, "sc.exe"), ["query", SERVICE_NAME], [NO_SUCH_SERVICE]);
  if (r.code === NO_SUCH_SERVICE) return null;
  const m = /STATE\s*:\s*(\d+)/.exec(r.out);
  if (!m) throw new Error("sc.exe query gave no state");
  return Number(m[1]);
}

async function waitForState(env: Env, wanted: number, seconds: number): Promise<boolean> {
  for (let i = 0; i < seconds * 2; i++) {
    if (serviceState(env) === wanted) return true;
    await sleep(500);
  }
  return false;
}

/** Stops the service and waits until Windows says it has stopped. Nothing to do when it is not there or not running. */
export async function stopService(env: Env): Promise<void> {
  for (let i = 0; i < 120; i++) {
    const state = serviceState(env);
    if (state === null || state === STOPPED) return;
    // asked again every five seconds: a service that is still starting takes no stop yet (1061). 1062: it was not started
    if (i % 10 === 0) run(system32(env, "sc.exe"), ["stop", SERVICE_NAME], [1061, 1062]);
    await sleep(500);
  }
  throw new Error("the service did not stop within 60 s");
}

/** True once /api/health says ok on this computer; asked once a second for `seconds`. */
async function healthy(port: number, seconds: number): Promise<boolean> {
  for (let i = 0; i < seconds; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (r.ok && ((await r.json()) as { ok?: boolean }).ok === true) return true;
    } catch {
      // not up yet
    }
    await sleep(1000);
  }
  return false;
}

/** Starts the service and waits until Windows says it runs and the app answers on `port`. False when it does not within `seconds`. */
export async function startService(env: Env, port: number, seconds: number): Promise<boolean> {
  // 1056: it runs already
  run(system32(env, "sc.exe"), ["start", SERVICE_NAME], [1056]);
  return (await waitForState(env, RUNNING, 30)) && (await healthy(port, seconds));
}
