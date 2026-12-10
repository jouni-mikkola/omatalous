/**
 * Installs and removes the Windows service. Run elevated by the installer, and by the updater for a new version: both
 * take this one path. Every program started here is named by its full path under the Windows folder, with fixed
 * arguments and no shell.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { hostname } from "node:os";
import { win32 } from "node:path";
import { APP_VERSION } from "../version.ts";
import { type Layout, layoutOf, SERVICE_ACCOUNT, SERVICE_NAME, versionDir, WRAPPER_EXE } from "./layout.ts";
import { newEnvFile, parseEnvFile, serviceXml, withEnvValue } from "./service-config.ts";

const { join, resolve } = win32;

/** SYSTEM and the Administrators group by their fixed ids: their names differ by the language of Windows. */
const SYSTEM = "*S-1-5-18";
const ADMINISTRATORS = "*S-1-5-32-544";
/** `sc.exe` answers this when no service has the name. */
const NO_SUCH_SERVICE = 1060;
/** The state numbers of `sc.exe query`. */
const STOPPED = 1;
const RUNNING = 4;

type Env = Record<string, string | undefined>;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Runs a program to its end. The exit code is returned when it is one of `allow`, any other throws with the program's own words. */
function run(file: string, args: string[], allow: number[] = [], childEnv?: Env): { code: number; out: string } {
  try {
    return { code: 0, out: execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], windowsHide: true, env: childEnv }) };
  } catch (err) {
    const e = err as { status?: number | null; stdout?: string; stderr?: string; message: string };
    if (typeof e.status === "number" && allow.includes(e.status)) return { code: e.status, out: e.stdout ?? "" };
    throw new Error(`${win32.basename(file)} ${args[0] ?? ""} failed (${e.status ?? "not started"}): ${(e.stderr || e.stdout || e.message).trim().slice(0, 500)}`);
  }
}

const system32 = (env: Env, exe: string) => join(env.SystemRoot ?? "C:\\Windows", "System32", exe);

/** The state number of the service, or null when Windows has no such service. */
function serviceState(env: Env): number | null {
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
async function stopService(env: Env): Promise<void> {
  const state = serviceState(env);
  if (state === null || state === STOPPED) return;
  // 1062: it was not started
  run(system32(env, "sc.exe"), ["stop", SERVICE_NAME], [1062]);
  if (!(await waitForState(env, STOPPED, 60))) throw new Error("the service did not stop within 60 s");
}

/**
 * Moves the service to its virtual account. `sc.exe` is asked first. Where it refuses the account without a password
 * (1057), Windows' own management interface is asked through PowerShell, with a fixed command.
 */
function setAccount(env: Env): void {
  const INVALID_ACCOUNT = 1057;
  if (run(system32(env, "sc.exe"), ["config", SERVICE_NAME, "obj=", SERVICE_ACCOUNT], [INVALID_ACCOUNT]).code === 0) return;
  const command = `$r = Invoke-CimMethod -InputObject (Get-CimInstance Win32_Service -Filter "Name='${SERVICE_NAME}'") -MethodName Change -Arguments @{ StartName = '${SERVICE_ACCOUNT}' }; exit $r.ReturnValue`;
  run(join(env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", command]);
}

/** The first port from `from` up that nothing on this computer listens on. */
async function freePort(from: number): Promise<number> {
  for (let port = from; port < from + 100; port++) {
    const free = await new Promise<boolean>((done) => {
      const probe = createServer();
      probe.once("error", () => done(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => done(true)));
    });
    if (free) return port;
  }
  throw new Error(`no free port from ${from} to ${from + 99}`);
}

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

/**
 * The household's folder is closed to ordinary users: SYSTEM and the administrators own all of it, the service account
 * changes its data, secrets and logs and reads the settings file. The updater's two folders stay the administrators'.
 */
function setAccess(env: Env, layout: Layout): void {
  const icacls = system32(env, "icacls.exe");
  run(icacls, [layout.dataRoot, "/inheritance:r", "/grant:r", `${SYSTEM}:(OI)(CI)F`, `${ADMINISTRATORS}:(OI)(CI)F`]);
  for (const dir of [layout.data, layout.secrets, layout.logs]) run(icacls, [dir, "/grant:r", `${SERVICE_ACCOUNT}:(OI)(CI)M`]);
  run(icacls, [layout.envFile, "/grant:r", `${SERVICE_ACCOUNT}:R`]);
}

/** The one firewall rule of the install, by its name. */
const FIREWALL_RULE = `name=${SERVICE_NAME}`;

/** Lets the home network in: the rule is for private and domain networks, never for a public one. */
function openFirewall(env: Env, port: number): void {
  const netsh = system32(env, "netsh.exe");
  // 1: there was no rule to replace
  run(netsh, ["advfirewall", "firewall", "delete", "rule", FIREWALL_RULE], [1]);
  run(netsh, ["advfirewall", "firewall", "add", "rule", FIREWALL_RULE, "dir=in", "action=allow", "protocol=TCP", `localport=${port}`, "profile=private,domain"]);
}

/**
 * Puts the version this helper belongs to in place and starts it: copies the payload folder under Program Files unless it
 * runs from there, writes the wrapper's XML, makes the data folders with their access lists, registers the service
 * under its own account and waits for the health check. An install that is there already keeps its settings file, its
 * data and its port. Prints the address, and returns the exit code.
 *
 * `lan` opens the app to the other devices of the home network: the server listens on every address and the firewall
 * gets one rule for the port. Without it nothing of that is touched, so an update keeps what the install chose.
 */
export async function installService(payloadDir: string, lan: boolean, env: Env = process.env): Promise<number> {
  const layout = layoutOf(env);
  const target = versionDir(layout, APP_VERSION);
  const payload = resolve(payloadDir);
  for (const part of ["node.exe", join("dist", "node.js"), join("service", WRAPPER_EXE)]) {
    if (!existsSync(join(payload, part))) throw new Error(`${payload} is not an Omatalous payload: ${part} is missing`);
  }

  await stopService(env);
  if (payload.toLowerCase() !== target.toLowerCase()) {
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    cpSync(payload, target, { recursive: true });
  }
  copyFileSync(join(target, "service", WRAPPER_EXE), layout.wrapperExe);
  writeFileSync(layout.wrapperXml, serviceXml(layout, target));

  for (const dir of [layout.data, layout.secrets, layout.logs, layout.updates, layout.journal]) mkdirSync(dir, { recursive: true });
  if (!existsSync(layout.envFile)) writeFileSync(layout.envFile, newEnvFile(await freePort(8080), hostname()));
  if (lan) writeFileSync(layout.envFile, withEnvValue(readFileSync(layout.envFile, "utf8"), "HOST", "0.0.0.0"));
  const port = portOf(layout);
  if (lan) openFirewall(env, port);
  // what the Start menu and the desktop open: the address with the port this install runs on
  if (existsSync(join(target, "omatalous.ico"))) copyFileSync(join(target, "omatalous.ico"), layout.icon);
  writeFileSync(layout.shortcut, `[InternetShortcut]\r\nURL=http://localhost:${port}/\r\nIconFile=${layout.icon}\r\nIconIndex=0\r\n`);

  if (serviceState(env) === null) {
    run(layout.wrapperExe, ["install"]);
    // an account of its own with no rights beyond its folders; Windows makes it with the service and keeps no password
    setAccount(env);
  }
  setAccess(env, layout);

  run(system32(env, "sc.exe"), ["start", SERVICE_NAME]);
  if (!(await waitForState(env, RUNNING, 30)) || !(await healthy(port, 120))) {
    console.error(`Omatalous ${APP_VERSION} was installed but did not answer on port ${port}. The log is in ${layout.logs}.`);
    return 1;
  }
  console.log(`Omatalous ${APP_VERSION} runs at http://localhost:${port}`);
  return 0;
}

const portOf = (layout: Layout): number => Number(parseEnvFile(readFileSync(layout.envFile, "utf8")).PORT ?? "8080");

/**
 * Prints the address to open after an install: with the one-time code of the first admin while no user exists (the page
 * reads it from the fragment, which is never sent to the server), else the plain address. The code comes from the
 * server's own command line, run with the service's settings.
 */
export function printSetupLink(payloadDir: string, env: Env = process.env): number {
  const layout = layoutOf(env);
  const address = `http://localhost:${portOf(layout)}/`;
  const args = ["--disable-warning=ExperimentalWarning", `--env-file-if-exists=${layout.envFile}`, join(resolve(payloadDir), "dist", "node.js"), "setup-code"];
  const { out } = run(process.execPath, args, [], { ...env, DATA_DIR: layout.data, APP_SECRET_FILE: join(layout.secrets, "app_secret") });
  const code = out.trim().split(/\r?\n/).pop() ?? "";
  console.log(/^[a-z0-9]{4}(-[a-z0-9]{4}){3}$/.test(code) ? `${address}#koodi=${code}` : address);
  return 0;
}

/**
 * Removes the service and its wrapper. The version folders are left to the uninstaller, as this helper runs from one of
 * them. The household's folder stays unless `purge` is set.
 */
export async function uninstallService(purge: boolean, env: Env = process.env): Promise<number> {
  const layout = layoutOf(env);
  await stopService(env);
  if (serviceState(env) !== null) run(layout.wrapperExe, ["uninstall"]);
  for (const file of [layout.wrapperExe, layout.wrapperXml, layout.shortcut, layout.icon]) rmSync(file, { force: true });
  // 1: the install opened no port
  run(system32(env, "netsh.exe"), ["advfirewall", "firewall", "delete", "rule", FIREWALL_RULE], [1]);
  if (purge) rmSync(layout.dataRoot, { recursive: true, force: true });
  console.log(purge ? "Omatalous and its data were removed." : `Omatalous was removed. Its data stays in ${layout.dataRoot}.`);
  return 0;
}
