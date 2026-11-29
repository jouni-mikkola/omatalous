/**
 * Decision: is the bank fetch failing so that the household should look at it now. One definition, read by the server
 * (the Tarkistettavat item) and the web (the notice at the top). `sync_runs` has no connection, so this tells per user.
 */

/** What this reads of a finished fetch run. */
export interface HealthRun {
  status: "ok" | "partial" | "failed";
  finishedAt: string | null;
}

/** How many of the newest finished runs must have failed in a row. Partial runs brought rows and do not count. */
const FAILED_RUNS = 2;

interface ConnectionHealth {
  id: "sync_failing";
  kind: "sync_failing";
  /** When the newest failed run ended. */
  lastAt: string;
}

/** `lastRuns`: the newest finished runs, newest first. A shorter list than FAILED_RUNS says nothing. */
export function connectionHealth(lastRuns: readonly HealthRun[]): ConnectionHealth[] {
  const newest = lastRuns.slice(0, FAILED_RUNS);
  const lastAt = newest[0]?.finishedAt;
  return newest.length === FAILED_RUNS && lastAt && newest.every((r) => r.status === "failed") ? [{ id: "sync_failing", kind: "sync_failing", lastAt }] : [];
}
