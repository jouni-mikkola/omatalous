/**
 * Installs and removes the Windows service. Run elevated by the installer, and by the updater for a new version: both
 * take this one path. Every program started here is named by its full path under the Windows folder, with fixed
 * arguments and no shell.
 */
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { hostname } from "node:os";
import { win32 } from "node:path";
import { APP_VERSION } from "../version.ts";
import { readJournal, writeJournal } from "./journal.ts";
import { type Layout, layoutOf, SERVICE_ACCOUNT, SERVICE_NAME, versionDir, WRAPPER_EXE } from "./layout.ts";
import { type Env, run, serviceState, startService, stopService, system32 } from "./service.ts";
import { registerTask, removeTask } from "./task.ts";
import { newEnvFile, parseEnvFile, serviceXml, withEnvValue } from "./service-config.ts";

const { join, resolve } = win32;

/** SYSTEM and the Administrators group by their fixed ids: their names differ by the language of Windows. */
const SYSTEM = "*S-1-5-18";
const ADMINISTRATORS = "*S-1-5-32-544";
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

/** Makes the service run the version in `dir` from its next start: the wrapper that version shipped with, and its XML. The service is stopped. */
export function pointServiceAt(layout: Layout, dir: string): void {
  copyFileSync(join(dir, "service", WRAPPER_EXE), layout.wrapperExe);
  writeFileSync(layout.wrapperXml, serviceXml(layout, dir));
}

/**
 * The command line of the server in the version folder `dir`, run with the service's own settings and data. `input` is
 * its stdin. The exit code is returned when it is one of `allow`.
 */
export function appCli(layout: Layout, dir: string, args: string[], env: Env, opts: { allow?: number[]; input?: string; seconds?: number } = {}): { code: number; out: string } {
  const words = ["--disable-warning=ExperimentalWarning", `--env-file-if-exists=${layout.envFile}`, join(dir, "dist", "node.js"), ...args];
  const childEnv = { ...env, DATA_DIR: layout.data, APP_SECRET_FILE: join(layout.secrets, "app_secret") };
  return run(join(dir, "node.exe"), words, opts.allow ?? [], { env: childEnv, input: opts.input, seconds: opts.seconds ?? 300 });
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

  // the maintenance task first: a run of it holds node.exe of the version it runs from
  await removeTask(env);
  await stopService(env);
  if (payload.toLowerCase() !== target.toLowerCase()) {
    rmSync(target, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    mkdirSync(target, { recursive: true });
    cpSync(payload, target, { recursive: true });
  }
  pointServiceAt(layout, target);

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

  if (!(await startService(env, port, 120))) {
    console.error(`Omatalous ${APP_VERSION} was installed but did not answer on port ${port}. The log is in ${layout.logs}.`);
    return 1;
  }
  // the updater's record: this version runs. An install over another version leaves nothing to go back to
  const before = readJournal(layout);
  writeJournal(layout, before?.current === APP_VERSION ? { ...before, pending: null } : { current: APP_VERSION, previous: null, pending: null });
  registerTask(env, layout, APP_VERSION);
  console.log(`Omatalous ${APP_VERSION} runs at http://localhost:${port}`);
  return 0;
}

export const portOf = (layout: Layout): number => Number(parseEnvFile(readFileSync(layout.envFile, "utf8")).PORT ?? "8080");

/**
 * Prints the address to open after an install: with the one-time code of the first admin while no user exists (the page
 * reads it from the fragment, which is never sent to the server), else the plain address. The code comes from the
 * server's own command line, run with the service's settings.
 */
export function printSetupLink(payloadDir: string, env: Env = process.env): number {
  const layout = layoutOf(env);
  const address = `http://localhost:${portOf(layout)}/`;
  const { out } = appCli(layout, resolve(payloadDir), ["setup-code"], env);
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
  await removeTask(env);
  await stopService(env);
  if (serviceState(env) !== null) run(layout.wrapperExe, ["uninstall"]);
  for (const file of [layout.wrapperExe, layout.wrapperXml, layout.shortcut, layout.icon]) rmSync(file, { force: true });
  // 1: the install opened no port
  run(system32(env, "netsh.exe"), ["advfirewall", "firewall", "delete", "rule", FIREWALL_RULE], [1]);
  if (purge) rmSync(layout.dataRoot, { recursive: true, force: true });
  console.log(purge ? "Omatalous and its data were removed." : `Omatalous was removed. Its data stays in ${layout.dataRoot}.`);
  return 0;
}
