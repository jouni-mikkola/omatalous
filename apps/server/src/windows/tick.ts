/**
 * The Windows side of the maintenance channel (services/ops.ts). A scheduled task runs `tick` once a minute as SYSTEM
 * (task.ts). A tick asks the app for a request through the app's own command line (`ops poll`), carries out the one
 * action the request names, and reports back (`ops report`). Then it waits out its minute for the app's wake file, so a
 * request an admin makes starts within seconds.
 *
 * The helper takes nothing from the database but the id and the name of an action, and the name picks one of the six
 * fixed actions here. An id is written to the helper's own folder before its action starts and is sent with every
 * poll, so a database that was put back cannot make an action run twice. A result stays in that folder until the app
 * has taken it.
 */
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { win32 } from "node:path";
import { appCli } from "./install.ts";
import { type Layout, layoutOf, versionDir } from "./layout.ts";
import { parseEnvFile } from "./service-config.ts";
import { type Env, run } from "./service.ts";
import { registerTask } from "./task.ts";
import { checkUpdate, installFacts, type Outcome, runPrune, runRestart, runRollback, runUpdate, settleInterrupted } from "./update.ts";

const { join } = win32;

/**
 * What the helper says it is in every call: the level of the protocol it speaks (that of scripts/ops-helper.sh), and
 * that it is the Windows one, which has no system check and no renewal of itself (services/ops-validate.ts).
 */
export const HELPER_VERSION = "6-windows";

const ACTIONS = ["check-update", "update", "rollback", "restart", "logs", "prune"] as const;
type Action = (typeof ACTIONS)[number];

const OPS_ID = /^op_[0-9a-f]{16}$/;
const STEP = /^STEP: (\d{1,2})\/(\d{1,2}) (.{1,100})$/;
/** The ids sent with a poll, and the entries kept: the newest of the folder. */
const KEPT_REQUESTS = 50;
/** The lines of each log file the `logs` action sends. */
const LOG_LINES = 100;
const LOG_TAIL_BYTES = 64 * 1024;
const HELPER_LOG_BYTES = 1024 * 1024;
const HOUR_MS = 3600_000;
const LOCK_STALE_MS = 2 * HOUR_MS;

/** A request as the poll hands it out. The action is checked against the fixed list where it is carried out. */
export interface Polled {
  id: string;
  action: string;
}

/**
 * The request in the answer of `ops poll`, or null for none. The answer must be exactly one of the two shapes the app
 * prints; anything else throws and nothing is run.
 */
export function parsePoll(out: string): Polled | null {
  const text = out.trim();
  if (text.length > 8192) throw new Error("the poll answer is too long");
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch {
    throw new Error("the poll answer is not JSON");
  }
  const keys = (v: unknown): string => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.keys(v).sort().join() : "?");
  if (keys(answer) !== "request") throw new Error("the poll answer has an unexpected shape");
  const request = (answer as { request: unknown }).request;
  if (request === null) return null;
  if (keys(request) !== "action,id,params,secret") throw new Error("the poll answer has an unexpected shape");
  const { id, action, params, secret } = request as Record<string, unknown>;
  if (typeof id !== "string" || !OPS_ID.test(id) || typeof action !== "string" || !/^[a-z-]{1,30}$/.test(action) || keys(params) !== "" || secret !== null) throw new Error("the poll answer has an unexpected shape");
  return { id, action };
}

/** What `ops report` is given. */
interface Report {
  id: string;
  status: "ok" | "failed";
  exit_code: number;
  summary: string;
  output: string;
  state: Record<string, unknown>;
}

/** One request in the helper's folder: written when it is taken, completed with its result, and marked once the app has the result. */
interface Entry {
  id: string;
  action: string;
  started: string;
  result: Report | null;
  reported: boolean;
}

interface Tick {
  env: Env;
  layout: Layout;
  /** `journal\requests` */
  requests: string;
}

// ── the helper's own folder ──────────────────────────────

function log(t: Tick, line: string): void {
  const file = join(t.layout.journal, "helper.log");
  try {
    if (existsSync(file) && statSync(file).size > HELPER_LOG_BYTES) renameSync(file, `${file}.1`);
    appendFileSync(file, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // a log line is never worth failing for
  }
}

const entryFile = (t: Tick, id: string): string => join(t.requests, `${id}.json`);

function writeEntry(t: Tick, entry: Entry): void {
  const file = entryFile(t, entry.id);
  writeFileSync(`${file}.new`, JSON.stringify(entry));
  renameSync(`${file}.new`, file);
}

/** The entries of the folder, newest first. Older ones than the kept count are removed. */
function entries(t: Tick): Entry[] {
  const found: { entry: Entry; at: number }[] = [];
  for (const name of readdirSync(t.requests)) {
    if (!/^op_[0-9a-f]{16}\.json$/.test(name)) continue;
    try {
      const file = join(t.requests, name);
      found.push({ entry: JSON.parse(readFileSync(file, "utf8")) as Entry, at: statSync(file).mtimeMs });
    } catch {
      // half written by a run that was killed: the next poll hands the request out again only if it never started
    }
  }
  found.sort((a, b) => Date.parse(b.entry.started) - Date.parse(a.entry.started) || b.at - a.at);
  for (const old of found.slice(KEPT_REQUESTS)) if (old.entry.reported) rmSync(entryFile(t, old.entry.id), { force: true });
  return found.slice(0, KEPT_REQUESTS).map((f) => f.entry);
}

// ── the app's command line ───────────────────────────────

/** The folder of the version that runs now: its command line is the one that reads today's database. */
const appDir = (t: Tick): string => versionDir(t.layout, installFacts(t.env).version);

function ops(t: Tick, command: string, more: string[], input?: string): { code: number; out: string } {
  return appCli(t.layout, appDir(t), ["ops", command, "--helper", HELPER_VERSION, ...more], t.env, { allow: [1], input, seconds: 60 });
}

/** Gives the app every result it does not have yet. One it does not take stays for the next tick. */
function sendResults(t: Tick): void {
  for (const entry of entries(t).reverse()) {
    if (!entry.result || entry.reported) continue;
    try {
      const answer = JSON.parse(ops(t, "report", [], JSON.stringify(entry.result)).out.trim()) as { ok?: unknown };
      if (answer.ok !== true) log(t, `report ${entry.id}: the app refused it`);
      // a refused report is not sent again: the app would refuse it for ever
      writeEntry(t, { ...entry, reported: true });
    } catch (err) {
      log(t, `report ${entry.id} waits: ${(err as Error).message}`);
    }
  }
}

function sendStep(t: Tick, id: string, line: string): void {
  const step = STEP.exec(line);
  if (!step) return;
  try {
    ops(t, "progress", [], JSON.stringify({ id, step: { n: Number(step[1]), m: Number(step[2]), text: step[3] } }));
  } catch {
    // the page shows the steps from the report then
  }
}

// ── the actions ──────────────────────────────────────────

/** The last lines of a file, read from its end. */
function tail(file: string): string {
  const size = statSync(file).size;
  const length = Math.min(size, LOG_TAIL_BYTES);
  const buffer = Buffer.alloc(length);
  const fd = openSync(file, "r");
  try {
    readSync(fd, buffer, 0, length, size - length);
  } finally {
    closeSync(fd);
  }
  return buffer.toString("utf8").split(/\r?\n/).filter(Boolean).slice(-LOG_LINES).join("\n");
}

function readLogs(t: Tick, say: (line: string) => void): Outcome {
  say("STEP: 1/1 Luetaan palvelujen lokit");
  for (const name of ["omatalous-service.out.log", "omatalous-service.err.log"]) {
    const file = join(t.layout.logs, name);
    if (!existsSync(file)) continue;
    say(`== ${name} ==`);
    say(tail(file));
  }
  return { code: 0, summary: "Luettu: palvelun loki." };
}

/** What every report says of the install; a check adds its answer. */
function stateOf(t: Tick): Record<string, unknown> {
  const facts = installFacts(t.env);
  const settings = parseEnvFile(readFileSync(t.layout.envFile, "utf8"));
  return {
    version: facts.version,
    channel: "release",
    mode: settings.HOST === "0.0.0.0" ? "lan" : "local",
    port: facts.port,
    ...(settings.APP_BASE_URL ? { address: settings.APP_BASE_URL } : {}),
    can_rollback: facts.canRollback,
  };
}

/**
 * Moves the scheduled task to the helper of the version that runs now, when that helper answers its self-test. One
 * that does not is left out: the task stays with the helper that works.
 */
function followVersion(t: Tick, say: (line: string) => void): void {
  const { version } = installFacts(t.env);
  const dir = versionDir(t.layout, version);
  try {
    run(join(dir, "node.exe"), [join(dir, "dist", "win-helper.js"), "self-test"], [], { env: t.env, seconds: 120 });
    registerTask(t.env, t.layout, version);
    say(`the maintenance task now runs the helper of ${version}`);
  } catch (err) {
    say(`the maintenance task stays with the helper it had: ${(err as Error).message}`);
  }
}

async function carryOut(t: Tick, request: Polled): Promise<void> {
  const started = new Date().toISOString();
  // from here on the id is one the helper has taken, whatever happens to this run or to the database
  writeEntry(t, { id: request.id, action: request.action, started, result: null, reported: false });
  log(t, `${request.id} ${request.action} begins`);
  const lines: string[] = [];
  const say = (line: string): void => {
    lines.push(line);
    sendStep(t, request.id, line);
  };
  const before = installFacts(t.env).version;
  let outcome: Outcome;
  let found: Record<string, unknown> = {};
  const action = (ACTIONS as readonly string[]).includes(request.action) ? (request.action as Action) : null;
  try {
    if (action === "check-update") {
      const answer = await checkUpdate(t.env, say);
      outcome = answer;
      if (answer.code === 0) found = { update_available: answer.latest !== null, ...(answer.latest ? { latest_version: answer.latest } : {}), checked_at: new Date().toISOString() };
    } else if (action === "update") {
      outcome = await runUpdate(t.env, say);
      if (outcome.code === 0) found = { update_available: false };
    } else if (action === "rollback") outcome = await runRollback(t.env, say);
    else if (action === "restart") outcome = await runRestart(t.env, say);
    else if (action === "prune") outcome = await runPrune(t.env, say);
    else if (action === "logs") outcome = readLogs(t, say);
    else outcome = { code: 1, summary: "Tuntematon toiminto." };
  } catch (err) {
    say((err as Error).message);
    outcome = { code: 1, summary: "Epäonnistui." };
  }
  const result: Report = { id: request.id, status: outcome.code === 0 ? "ok" : "failed", exit_code: outcome.code, summary: outcome.summary, output: lines.join("\n"), state: { ...stateOf(t), ...found } };
  writeEntry(t, { id: request.id, action: request.action, started, result, reported: false });
  log(t, `${request.id} ${request.action} ended with ${outcome.code}: ${outcome.summary}`);
  // after the result is kept: should Windows end this run when its own task is replaced, the result is still sent by the next one
  if (installFacts(t.env).version !== before) followVersion(t, (line) => log(t, line));
  // a change of version may have put an earlier database back, in which an earlier request is still open: the app hears every kept result again, and takes a repeated one as nothing new
  if (action === "update" || action === "rollback") for (const entry of entries(t)) if (entry.result && entry.id !== request.id) writeEntry(t, { ...entry, reported: false });
  sendResults(t);
}

// ── a tick ───────────────────────────────────────────────

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Waits until the app's wake file is there or the tick's time is up. True for the wake. */
async function woken(t: Tick, until: number): Promise<boolean> {
  const wake = join(t.layout.data, "ops", "wake");
  while (Date.now() < until) {
    // the wait comes first: a wake that a poll could not remove must not make the next poll follow at once
    await sleep(1000);
    if (existsSync(wake)) return true;
  }
  return false;
}

/**
 * Once an hour, and on the first tick of an install: asks GitHub for a newer release and tells the app what the
 * install is, so the page shows the version and an update without anyone asking. A check that fails (no network)
 * still tells the rest, and is tried again in an hour.
 */
async function hourly(t: Tick): Promise<void> {
  const mark = join(t.layout.journal, "checked");
  try {
    if (Date.now() - statSync(mark).mtimeMs < HOUR_MS) return;
  } catch {
    // never checked
  }
  writeFileSync(mark, "");
  let found: Record<string, unknown> = {};
  try {
    const answer = await checkUpdate(t.env, () => undefined);
    if (answer.code === 0) found = { update_available: answer.latest !== null, ...(answer.latest ? { latest_version: answer.latest } : {}), checked_at: new Date().toISOString() };
    else log(t, `hourly check: ${answer.summary}`);
  } catch (err) {
    log(t, `hourly check: ${(err as Error).message}`);
  }
  ops(t, "state", [], JSON.stringify({ ...stateOf(t), ...found }));
}

/** A request that was taken and has no result: the run that carried it out was killed. It ends as failed. */
function endCutOff(t: Tick): void {
  for (const entry of entries(t)) {
    if (entry.result) continue;
    const result: Report = { id: entry.id, status: "failed", exit_code: 1, summary: "Apuri keskeytyi kesken toiminnon.", output: "", state: stateOf(t) };
    writeEntry(t, { ...entry, result });
    log(t, `${entry.id} ${entry.action} was cut off and ends as failed`);
  }
}

/**
 * True for a lock whose run is gone: it is from before this start of Windows, its process is not there, or it is older
 * than any run may be (the task ends a run at two hours).
 */
function lockLeftBehind(lock: string): boolean {
  try {
    const taken = statSync(lock).mtimeMs;
    if (Date.now() - taken > LOCK_STALE_MS || taken < Date.now() - uptime() * 1000) return true;
    const pid = Number(readFileSync(lock, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return Date.now() - taken > 60_000;
    try {
      process.kill(pid, 0);
      return false;
    } catch (err) {
      // EPERM: there is such a process
      return (err as NodeJS.ErrnoException).code === "ESRCH";
    }
  } catch {
    return false;
  }
}

/**
 * One run of the scheduled task. It stays 50 seconds for the app's wake after its first poll (a test that runs it by
 * hand does not wait them: OPS_TEST=1 and OPS_T_TICK=<seconds>). Always exit code 0 unless the helper's own folder
 * cannot be used: the task runs again in a minute whatever happened.
 */
export async function tick(env: Env): Promise<number> {
  const seconds = env.OPS_TEST === "1" && /^\d{1,2}$/.test(env.OPS_T_TICK ?? "") ? Number(env.OPS_T_TICK) : 50;
  const layout = layoutOf(env);
  const t: Tick = { env, layout, requests: join(layout.journal, "requests") };
  mkdirSync(t.requests, { recursive: true });
  const lock = join(layout.journal, "tick.lock");
  if (lockLeftBehind(lock)) rmSync(lock, { force: true });
  try {
    writeFileSync(lock, String(process.pid), { flag: "wx" });
  } catch {
    return 0;
  }
  const until = Date.now() + seconds * 1000;
  try {
    // an update the computer went down in the middle of is taken back before anything else
    const settled = await settleInterrupted(env, (line) => log(t, line));
    if (settled.code !== 0) log(t, settled.summary);
    endCutOff(t);
    sendResults(t);
    await hourly(t);
    for (;;) {
      const done = entries(t).map((entry) => entry.id);
      const request = parsePoll(ops(t, "poll", done.length ? ["--done", done.join(",")] : []).out);
      if (request) await carryOut(t, request);
      else if (!(await woken(t, until))) break;
    }
  } catch (err) {
    log(t, `tick: ${(err as Error).message}`);
  } finally {
    rmSync(lock, { force: true });
  }
  return 0;
}

/** The answer a new version's helper gives before the task is moved to it: it starts, reads the install, and the app answers its poll. */
export function selfTest(env: Env): number {
  const layout = layoutOf(env);
  const t: Tick = { env, layout, requests: join(layout.journal, "requests") };
  const answer = parsePoll(ops(t, "poll", ["--dry"]).out);
  if (answer !== null) throw new Error("the app handed out a request to a dry poll");
  stateOf(t);
  console.log("self-test ok");
  return 0;
}
