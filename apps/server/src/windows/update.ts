/**
 * Changes the version of a Windows install, and takes the change back. Run elevated by the helper.
 *
 * An update, in the order that keeps the household's data safe:
 *   1. The latest release is asked for (release-source.ts). Only a later version than the running one is taken.
 *   2. The archive and its signature are fetched into `updates\`. The archive is unpacked only after the signature shows
 *      that the project's release workflow made these very bytes on the release's revision (release-signature.ts), and
 *      the manifest inside names that version and revision. It is read in memory and only plain files are written.
 *   3. The running version takes a checked copy of the database (`copy pre-update` of its command line).
 *   4. The new version tries its migrations on that copy (`migrate-check`). A failure ends here with exit code 3: the old
 *      version never stopped and nothing changed.
 *   5. The journal notes the change, the service stops, is pointed at the new folder and starts. It has three times the
 *      migration time, at least 120 s, to answer.
 *   6. No answer: the service stops, and the old version is asked whether it opens the database as it now is. If not, the
 *      database is moved aside as `pre-rollback-*` and the copy of step 3 is put back. The old version starts again.
 *
 * One earlier version stays on disk, with the copy taken before the step away from it: that is what `rollback` goes
 * back to. The sentences an admin reads are Finnish, the same ones the Linux helper says (services/ops-english.ts
 * holds their English); the lines of the log are English.
 */
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from "node:fs";
import { win32 } from "node:path";
import { readTarGz, type TarLimits } from "../modules/tar.ts";
import { APP_VERSION } from "../version.ts";
import { appCli, pointServiceAt, portOf } from "./install.ts";
import { type Journal, type Previous, readJournal, writeJournal } from "./journal.ts";
import { type Layout, layoutOf, versionDir } from "./layout.ts";
import { archiveName, download, latestRelease, MAX_ARCHIVE_BYTES, newerThan, ReleaseError, type ReleaseOffer, sourceOf } from "./release-source.ts";
import { type Env, startService, stopService } from "./service.ts";
import { type Verify, verifierOf } from "./update-verify.ts";

const { join, dirname } = win32;

const MB = 1024 * 1024;
/** What a release archive may hold: about 300 files and 125 MB today, node.exe the largest. */
const RELEASE_LIMITS: TarLimits = { entries: 3000, fileBytes: 200 * MB, totalBytes: 500 * MB, packedBytes: MAX_ARCHIVE_BYTES, dotSlash: true };
/** The room an update needs on the program's disk: the download, the unpacked version and some air. */
const ROOM_MB = 600;
const PARTS = ["node.exe", "dist/node.js", "dist/win-helper.js", "service/omatalous-service.exe", "public/index.html", "manifest.json"];
const KEPT_UPDATE_COPIES = 5;
const KEPT_ROLLBACK_COPIES = 3;
/** A lock older than this was left by a run that died. An update takes minutes. */
const LOCK_STALE_MS = 3600_000;

/** The seconds a new version has to answer, at least. A test of a version that never answers does not wait them: OPS_TEST=1 and OPS_T_WAIT=<seconds>. */
const answerWait = (env: Env): number => (env.OPS_TEST === "1" && /^\d{1,3}$/.test(env.OPS_T_WAIT ?? "") ? Number(env.OPS_T_WAIT) : 120);

/** How an action ended: the helper's exit code, and the one sentence the admin reads. */
export interface Outcome {
  code: number;
  summary: string;
}

interface Ctx {
  env: Env;
  layout: Layout;
  /** A line of the log. */
  say: (line: string) => void;
  /** `STEP: n/m text`, the progress the page shows. */
  step: (n: number, m: number, text: string) => void;
  verify: Verify;
}

function contextOf(env: Env, say: (line: string) => void): Ctx {
  const layout = layoutOf(env);
  return { env, layout, say, step: (n, m, text) => say(`STEP: ${n}/${m} ${text}`), verify: verifierOf(env, layout) };
}

const dbOf = (layout: Layout): string => join(layout.data, "banking.db");
const backupsOf = (layout: Layout): string => join(layout.data, "backups");
const stamp = (at: Date): string => at.toISOString().replace(/[-:]/g, "").replace(/\..*/, "");

/** The record of this install; one from before the updater (or with no record) runs the version this helper belongs to. */
function journalOf(layout: Layout): Journal {
  return readJournal(layout) ?? { current: APP_VERSION, previous: null, pending: null };
}

/** One change at a time: the file is made by whoever gets there first and removed when they are done. */
function withLock<T>(layout: Layout, busy: T, work: () => Promise<T>): Promise<T> {
  mkdirSync(layout.journal, { recursive: true });
  const lock = join(layout.journal, "lock");
  try {
    if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true });
  } catch {
    // no lock
  }
  try {
    closeSync(openSync(lock, "wx"));
  } catch {
    return Promise.resolve(busy);
  }
  return work().finally(() => rmSync(lock, { force: true }));
}

// ── the database ─────────────────────────────────────────

interface MigrateAnswer {
  code: number;
  applied: string[];
  elapsedMs: number;
  line: string;
}

/** Asks the version in `dir` to try its migrations on a copy of `file`. The file itself is only read. */
function migrateCheck(c: Ctx, dir: string, file: string): MigrateAnswer {
  const r = appCli(c.layout, dir, ["migrate-check", file], c.env, { allow: [1, 2], seconds: 1800 });
  const line = r.out.split(/\r?\n/).filter((l) => l.startsWith("{")).pop() ?? "";
  let report: { applied?: unknown; elapsedMs?: unknown } = {};
  try {
    report = JSON.parse(line) as typeof report;
  } catch {
    // no report: the code says it failed
  }
  return { code: r.code, applied: Array.isArray(report.applied) ? (report.applied as string[]) : [], elapsedMs: typeof report.elapsedMs === "number" ? report.elapsedMs : 0, line: line.slice(0, 600) };
}

/** True when the version in `dir` opens the live database as it is and would change nothing in it. The service is stopped. */
function readsDatabase(c: Ctx, dir: string): boolean {
  if (!existsSync(dbOf(c.layout))) return true;
  try {
    const answer = migrateCheck(c, dir, dbOf(c.layout));
    return answer.code === 0 && answer.applied.length === 0;
  } catch (err) {
    c.say(`the earlier version could not be asked about the database: ${(err as Error).message}`);
    return false;
  }
}

/** Moves the live database aside as `pre-rollback-*` and puts `copy` in its place. The service is stopped. */
function putBack(c: Ctx, copy: string): void {
  const db = dbOf(c.layout);
  const aside = join(backupsOf(c.layout), `pre-rollback-${stamp(new Date())}.db`);
  for (const tail of ["", "-wal", "-shm"]) if (existsSync(db + tail)) renameSync(db + tail, aside + tail);
  copyFileSync(copy, db);
  c.say(`the database of before the update is back (${copy}); the one that was there is ${aside}`);
}

/** The copies of one kind in the backups folder, newest first by name (the name carries the time). */
function copies(c: Ctx, kind: string): string[] {
  const dir = backupsOf(c.layout);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => new RegExp(`^${kind}-[0-9T]+\\.db$`).test(name))
    .sort()
    .reverse()
    .map((name) => join(dir, name));
}

/** The bytes of a file, or of everything under a folder. */
function bytesOf(path: string): number {
  try {
    const stat = statSync(path);
    if (!stat.isDirectory()) return stat.size;
    return readdirSync(path).reduce((sum, name) => sum + bytesOf(join(path, name)), 0);
  } catch {
    return 0;
  }
}

/** Removes what no rollback needs any more: version folders, old copies, downloads. Nothing here can fail an action. Returns the bytes it freed. */
function prune(c: Ctx, journal: Journal): number {
  const keep = new Set([journal.current, journal.previous?.version, APP_VERSION]);
  const versions = join(c.layout.root, "versions");
  const gone: string[] = [];
  let freed = 0;
  try {
    for (const name of readdirSync(versions)) if (!keep.has(name)) gone.push(join(versions, name));
    for (const file of copies(c, "pre-update").slice(KEPT_UPDATE_COPIES)) if (file !== journal.previous?.copy) gone.push(file);
    for (const file of copies(c, "pre-rollback").slice(KEPT_ROLLBACK_COPIES)) gone.push(file, `${file}-wal`, `${file}-shm`);
    for (const name of readdirSync(c.layout.updates)) if (name.startsWith("omatalous-")) gone.push(join(c.layout.updates, name));
    for (const path of gone) {
      const bytes = bytesOf(path);
      rmSync(path, { recursive: true, force: true });
      if (bytes > 0) c.say(`removed ${path}`);
      freed += bytes;
    }
  } catch (err) {
    c.say(`cleaning up: ${(err as Error).message}`);
  }
  return freed;
}

// ── the version folder ───────────────────────────────────

/** Writes the files of a checked archive as the folder of its version. Throws when the archive is not that version of Omatalous. */
function unpack(c: Ctx, archive: Buffer, offer: ReleaseOffer): string {
  const tar = readTarGz(archive, RELEASE_LIMITS);
  for (const part of PARTS) if (!tar.files.has(part)) throw new Error(`the archive has no ${part}`);
  const manifest = JSON.parse(tar.files.get("manifest.json")!.toString("utf8")) as { version?: unknown; commit?: unknown };
  if (manifest.version !== offer.version) throw new Error(`the archive holds version ${String(manifest.version)}, the release is ${offer.version}`);
  if (manifest.commit !== offer.revision) throw new Error("the archive was made from another revision than the release stands on");
  const target = versionDir(c.layout, offer.version);
  const part = `${target}.part`;
  rmSync(part, { recursive: true, force: true });
  mkdirSync(part, { recursive: true });
  const at = (name: string) => join(part, ...name.split("/"));
  for (const dir of tar.dirs) mkdirSync(at(dir), { recursive: true });
  for (const [name, bytes] of tar.files) {
    mkdirSync(dirname(at(name)), { recursive: true });
    writeFileSync(at(name), bytes);
  }
  rmSync(target, { recursive: true, force: true });
  renameSync(part, target);
  return target;
}

// ── the change of version ────────────────────────────────

/**
 * Goes back to `from` after a change away from it did not hold. `after` is what the journal says once the old version
 * answers. True when it does.
 */
async function goBack(c: Ctx, from: Previous, after: Journal): Promise<boolean> {
  const dir = versionDir(c.layout, from.version);
  await stopService(c.env);
  if (!readsDatabase(c, dir)) {
    if (from.copy && existsSync(from.copy)) putBack(c, from.copy);
    else c.say(`version ${from.version} does not open the database as it is, and there is no copy from before the change`);
  }
  pointServiceAt(c.layout, dir);
  const up = await startService(c.env, portOf(c.layout), 120);
  writeJournal(c.layout, after);
  return up;
}

/** A change of version that an earlier run began and did not end (the computer went down in the middle): it is taken back. */
async function settle(c: Ctx, journal: Journal): Promise<Journal> {
  if (!journal.pending) return journal;
  const { to, ...from } = journal.pending;
  c.say(`an update to ${to} was left unfinished: going back to ${from.version}`);
  const after: Journal = { current: from.version, previous: journal.previous, pending: null };
  if (!(await goBack(c, from, after))) throw new Error(`version ${from.version} did not start again after the unfinished update`);
  return after;
}

function roomProblem(c: Ctx): string | null {
  try {
    const fs = statfsSync(c.layout.root);
    const free = Math.floor((fs.bavail * fs.bsize) / MB);
    return free < ROOM_MB ? `Levytila ei riitä (${free} Mt vapaana, päivitys vaatii ${ROOM_MB} Mt)` : null;
  } catch {
    return null;
  }
}

/** The latest release when it is later than `current`, null when there is nothing newer. Throws ReleaseError. */
async function newer(c: Ctx, current: string): Promise<ReleaseOffer | null> {
  const offer = await latestRelease(sourceOf(c.env));
  return offer && newerThan(offer.version, current) ? offer : null;
}

/** What `check-update` found: the versions, for the page and for the one line it prints. */
export interface CheckAnswer extends Outcome {
  current: string;
  latest: string | null;
  canRollback: boolean;
}

/** Asks whether a later version is out. Changes nothing. */
export async function checkUpdate(env: Env, say: (line: string) => void): Promise<CheckAnswer> {
  const c = contextOf(env, say);
  const journal = journalOf(c.layout);
  const facts = { current: journal.current, canRollback: journal.previous !== null && existsSync(versionDir(c.layout, journal.previous.version)) };
  try {
    const offer = await newer(c, journal.current);
    return { ...facts, code: 0, latest: offer?.version ?? null, summary: offer ? "Uusi versio on saatavilla." : "Uusin versio on käytössä." };
  } catch (err) {
    if (!(err instanceof ReleaseError)) throw err;
    say(err.message);
    return { ...facts, code: 1, latest: null, summary: "Uutta versiota ei voitu tarkistaa." };
  }
}

async function update(c: Ctx): Promise<Outcome> {
  const journal = await settle(c, journalOf(c.layout));
  const from = journal.current;
  const fromDir = versionDir(c.layout, from);
  if (!existsSync(fromDir)) throw new Error(`the folder of the running version ${from} is missing`);

  c.step(1, 4, "Tarkistetaan uusi versio");
  let offer: ReleaseOffer | null;
  try {
    offer = await newer(c, from);
  } catch (err) {
    if (!(err instanceof ReleaseError)) throw err;
    c.say(err.message);
    return { code: 1, summary: "Uutta versiota ei voitu tarkistaa. Mikään ei muuttunut." };
  }
  if (!offer) return { code: 0, summary: "Uusin versio on jo käytössä." };
  const room = roomProblem(c);
  if (room) return { code: 1, summary: room };

  c.step(2, 4, "Haetaan ja vaihdetaan versio");
  mkdirSync(c.layout.updates, { recursive: true });
  const file = join(c.layout.updates, archiveName(offer.version));
  let dir: string;
  try {
    const source = sourceOf(c.env);
    await download(source, offer.bundle, `${file}.sigstore.json`);
    await download(source, offer.archive, file);
  } catch (err) {
    c.say((err as Error).message);
    return { code: 1, summary: "Uutta versiota ei saatu ladattua. Mikään ei muuttunut." };
  }
  try {
    const archive = readFileSync(file);
    c.say(await c.verify(archive, readFileSync(`${file}.sigstore.json`, "utf8"), offer.revision));
    dir = unpack(c, archive, offer);
  } catch (err) {
    c.say(`version ${offer.version} is not taken: ${(err as Error).message}`);
    for (const left of [file, `${file}.sigstore.json`, `${versionDir(c.layout, offer.version)}.part`]) rmSync(left, { recursive: true, force: true });
    return { code: 1, summary: "Uuden version allekirjoitus ei kelpaa. Mikään ei muuttunut." };
  }

  let copy: string | null = null;
  let wait = answerWait(c.env);
  if (existsSync(dbOf(c.layout))) {
    copy = appCli(c.layout, fromDir, ["copy", "pre-update"], c.env).out.trim().split(/\r?\n/).pop() ?? "";
    if (!/pre-update-[0-9T]+\.db$/.test(copy) || !existsSync(copy)) throw new Error("the running version made no copy of the database");
    c.say(`copy of the database: ${copy}`);
    const tried = migrateCheck(c, dir, copy);
    c.say(`migration check of ${offer.version} on the copy: ${tried.line || `exit code ${tried.code}`}`);
    if (tried.code !== 0) {
      rmSync(dir, { recursive: true, force: true });
      return { code: 3, summary: "Uuden version tietokantamuutokset epäonnistuivat kopiolla. Edellinen versio on käynnissä ja tiedot ovat ennallaan. Syy on lokissa." };
    }
    wait = Math.max(wait, Math.ceil((3 * tried.elapsedMs) / 1000));
  }

  const back: Previous = { version: from, copy };
  writeJournal(c.layout, { ...journal, pending: { ...back, to: offer.version } });
  // said while the old version still runs on the database as it was: the page hears it through that version
  c.step(3, 4, "Odotetaan sovelluksen vastausta");
  let up = false;
  try {
    await stopService(c.env);
    pointServiceAt(c.layout, dir);
    up = await startService(c.env, portOf(c.layout), wait);
  } catch (err) {
    c.say((err as Error).message);
  }
  if (!up) {
    c.say(`version ${offer.version} did not answer within ${wait} s: going back to ${from}`);
    const restored = await goBack(c, back, { ...journal, pending: null });
    return { code: 1, summary: restored ? "Päivitetty sovellus ei vastaa. Edellinen versio palautettiin." : "Päivitetty sovellus ei vastaa. Palautus ei onnistunut. Syy on lokissa." };
  }
  const after: Journal = { current: offer.version, previous: back, pending: null };
  writeJournal(c.layout, after);
  prune(c, after);
  c.step(4, 4, "Valmis");
  return { code: 0, summary: `Päivitetty: ${from} → ${offer.version}.` };
}

async function rollback(c: Ctx): Promise<Outcome> {
  const journal = await settle(c, journalOf(c.layout));
  const to = journal.previous;
  if (!to || !existsSync(versionDir(c.layout, to.version))) return { code: 1, summary: "Edellistä versiota ei ole tallessa." };
  c.step(1, 2, "Palautetaan edellinen versio");
  // the version that is left is not kept as a way forward: the next update fetches it again
  const up = await goBack(c, to, { current: to.version, previous: null, pending: null });
  if (!up) return { code: 1, summary: "Palautettu sovellus ei vastaa." };
  c.step(2, 2, "Valmis");
  return { code: 0, summary: `Edellinen versio palautettu: ${to.version}.` };
}

async function restart(c: Ctx): Promise<Outcome> {
  c.step(1, 2, "Käynnistetään sovellus uudelleen");
  await stopService(c.env);
  if (!(await startService(c.env, portOf(c.layout), 120))) return { code: 1, summary: "Sovellus ei vastaa uudelleenkäynnistyksen jälkeen." };
  c.step(2, 2, "Valmis");
  return { code: 0, summary: "Sovellus käynnistyi uudelleen." };
}

const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / MB))} Mt`;

function clean(c: Ctx): Promise<Outcome> {
  c.step(1, 1, "Poistetaan vanhat versiot");
  const freed = prune(c, journalOf(c.layout));
  return Promise.resolve({ code: 0, summary: freed > 0 ? `Levyltä vapautui ${megabytes(freed)} vanhoista versioista.` : "Ei vapautettavaa." });
}

/** What the page shows of the install beside a check's answer. */
export interface InstallFacts {
  version: string;
  canRollback: boolean;
  port: number;
}

export function installFacts(env: Env): InstallFacts {
  const layout = layoutOf(env);
  const journal = journalOf(layout);
  return { version: journal.current, canRollback: journal.previous !== null && existsSync(versionDir(layout, journal.previous.version)), port: portOf(layout) };
}

const BUSY: Outcome = { code: 1, summary: "Toinen toiminto on kesken." };

/** Guards an action: one at a time, and whatever it throws becomes a failure with the reason in the log. */
function guarded(env: Env, say: (line: string) => void, failed: string, action: (c: Ctx) => Promise<Outcome>): Promise<Outcome> {
  const c = contextOf(env, say);
  return withLock(c.layout, BUSY, () =>
    action(c).catch((err: Error) => {
      say(err.message);
      return { code: 1, summary: failed };
    }),
  );
}

/** Updates to the latest release when it is later than the running version. */
export const runUpdate = (env: Env, say: (line: string) => void): Promise<Outcome> => guarded(env, say, "Päivitys ei onnistunut. Syy on lokissa.", update);

/** Goes back to the version before the last update, with the database of before it when that version cannot read today's. */
export const runRollback = (env: Env, say: (line: string) => void): Promise<Outcome> => guarded(env, say, "Palautus ei onnistunut. Syy on lokissa.", rollback);

/** Takes back a change of version that an earlier run left unfinished. Nothing to do when there is none. */
export const settleInterrupted = (env: Env, say: (line: string) => void): Promise<Outcome> =>
  // asked without the lock: a tick with nothing to take back must not stand in the way of an update started by hand
  !journalOf(layoutOf(env)).pending
    ? Promise.resolve({ code: 0, summary: "" })
    : guarded(env, say, "an interrupted change of version could not be taken back", async (c) => {
        await settle(c, journalOf(c.layout));
        return { code: 0, summary: "" };
      });

/** Stops the service and starts it again. */
export const runRestart = (env: Env, say: (line: string) => void): Promise<Outcome> => guarded(env, say, "Uudelleenkäynnistys ei onnistunut.", restart);

/** Removes the version folders, copies and downloads no rollback needs. */
export const runPrune = (env: Env, say: (line: string) => void): Promise<Outcome> => guarded(env, say, "Siivous ei onnistunut. Syy on lokissa.", clean);
