/**
 * The updater's own record, `journal\state.json` in the household's folder (the administrators' only). It says which
 * version the service runs, which one it ran before and may go back to, and whether a change of version is under way.
 * It is the truth about the install: the database is not asked, so putting an older database back changes nothing here.
 *
 * The file is replaced whole: written beside itself, flushed and renamed, so a power cut leaves the old record or the
 * new one.
 */
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import { win32 } from "node:path";
import type { Layout } from "./layout.ts";

const XYZ = /^\d+\.\d+\.\d+$/;

/** The version to go back to, and the copy of the database taken before the step away from it (null: an install over it took none). */
export interface Previous {
  version: string;
  copy: string | null;
}

/** A change of version that has begun: the service is being moved from `from` to `to`. Removed when the change has ended either way. */
interface Pending extends Previous {
  to: string;
}

export interface Journal {
  /** The version the service is pointed at and last answered with. */
  current: string;
  previous: Previous | null;
  pending: Pending | null;
}

const fileOf = (layout: Layout): string => win32.join(layout.journal, "state.json");

const previousOf = (v: unknown): Previous | null => {
  if (typeof v !== "object" || v === null) return null;
  const { version, copy } = v as Record<string, unknown>;
  if (typeof version !== "string" || !XYZ.test(version)) return null;
  return { version, copy: typeof copy === "string" && copy ? copy : null };
};

/** The record as text holds it, or null when the text is not one (a version that is not X.Y.Z names a folder nobody made). */
export function parseJournal(text: string): Journal | null {
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (typeof o !== "object" || o === null || typeof o.current !== "string" || !XYZ.test(o.current)) return null;
  const from = previousOf(o.pending);
  const to = (o.pending as { to?: unknown } | null)?.to;
  return { current: o.current, previous: previousOf(o.previous), pending: from && typeof to === "string" && XYZ.test(to) ? { ...from, to } : null };
}

/** The record, or null when this install has none yet (one made by a version from before the updater) or it does not read. */
export function readJournal(layout: Layout): Journal | null {
  try {
    return parseJournal(readFileSync(fileOf(layout), "utf8"));
  } catch {
    return null;
  }
}

export function writeJournal(layout: Layout, journal: Journal): void {
  mkdirSync(layout.journal, { recursive: true });
  const file = fileOf(layout);
  const fd = openSync(`${file}.new`, "w");
  try {
    writeSync(fd, `${JSON.stringify(journal, null, 2)}\n`);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  renameSync(`${file}.new`, file);
}
