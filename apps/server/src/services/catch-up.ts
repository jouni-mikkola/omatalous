/**
 * Decision: which members' bank fetches the hourly tick makes outside a sync hour, to make up for a missed one or to try
 * again after a failure that may pass. The count of unattended fetches still rules: an account at its limit is never
 * counted as a reason, so catch-up and retries together never go beyond what the bank allows a day (bank-limit.ts).
 */
import { longestSyncGapMs } from "@banking/core";
import { accountsAtLimit, rateLimitedUntil } from "../connectors/bank-limit.ts";
import { readFetchProblems } from "../connectors/fetch-problems.ts";
import { accountKey } from "../db/household-repo.ts";
import type { Services } from "./context.ts";

const HOUR_MS = 3600_000;

/** An account older than the longest gap between sync hours plus this has missed a fetch. */
const CATCH_UP_MARGIN_MS = HOUR_MS;

/** A failed scheduled run is tried again after 1, 2 and 4 hours (the bank's advice for a failure that may pass), then it waits for the next sync hour. */
const RETRY_AFTER_HOURS = [1, 2, 4];

/** The tick comes at a fixed minute, a little after the start of the run it follows; this much early still counts as due. */
const TICK_TOLERANCE_MS = 10 * 60_000;

/** Runs this close after each other belong to one series of retries; a gap longer than the longest wait starts a new one. */
const SERIES_LINK_MS = 4 * HOUR_MS + TICK_TOLERANCE_MS;

/** The scheduled runs that failed one after another, newest first, as far as they belong to one series. */
async function failedSeries(s: Services, userId: string): Promise<number[]> {
  const runs = (await s.finance(userId).listSyncRuns(50)).filter((r) => r.trigger === "schedule" && r.status !== "running");
  const starts: number[] = [];
  for (const run of runs) {
    if (run.status !== "failed" && run.status !== "partial") break;
    const at = Date.parse(run.startedAt);
    if (starts.length && starts[starts.length - 1]! - at > SERIES_LINK_MS) break;
    starts.push(at);
  }
  return starts;
}

/**
 * The accounts (keys, by member) to fetch for outside a sync hour. After a failed scheduled run the account whose problem may pass is tried
 * again when the wait has passed (an ended consent has no active connection, and an account that is not linked or that the
 * bank asks the person to confirm has its own kind of problem, so none of those is tried). Otherwise an account that missed a fetch is caught up. Only those accounts are fetched, so one failing account does not use up the fetches of the member's others. Nothing
 * is due when no sync hour is set: the household chose to fetch only when it opens the app.
 */
export async function accountsDueOutsideSyncHour(s: Services): Promise<Map<string, Set<string>>> {
  const { syncHours } = s.instance.current;
  if (!syncHours.length) return new Map();
  const now = s.now().getTime();
  const staleBefore = now - longestSyncGapMs(syncHours) - CATCH_UP_MARGIN_MS;
  const due = new Map<string, Set<string>>();
  for (const userId of await s.users.usersWithActiveConnections()) {
    if (await rateLimitedUntil(s, userId)) continue;
    const repo = s.finance(userId);
    const activeIds = new Set((await repo.listConnections()).filter((c) => c.status === "active").map((c) => c.id));
    const accounts = (await repo.listAccounts()).filter((a) => a.externalId && a.connectionId && activeIds.has(a.connectionId));
    const problems = await readFetchProblems(s, userId);
    // a series that ended long ago is history: the member is judged by the age of the accounts
    const failed = await failedSeries(s, userId);
    const series = failed.length && now - failed[0]! <= SERIES_LINK_MS ? failed : [];
    let wanted: typeof accounts;
    if (series.length) {
      const wait = RETRY_AFTER_HOURS[series.length - 1];
      if (wait === undefined || now < series[0]! + wait * HOUR_MS - TICK_TOLERANCE_MS) continue;
      // only a cause that may pass: an account that waits for the person (or the bank's limit) is not asked again
      wanted = accounts.filter((a) => problems[a.id]?.kind === "failed" && problems[a.id]!.transient);
    } else {
      // a failed account waits for its sync hour once its series of retries is over
      wanted = accounts.filter((a) => (problems[a.id]?.kind ?? "none") === "none" && (!a.lastSyncedAt || Date.parse(a.lastSyncedAt) < staleBefore));
    }
    if (!wanted.length) continue;
    // the whole 24 hours count: this fetch is at any minute, so none may be the fifth within a day
    const full = await accountsAtLimit(s, wanted.map(accountKey), "schedule", true);
    const keys = wanted.map(accountKey).filter((k) => !full.has(k));
    if (keys.length) due.set(userId, new Set(keys));
  }
  return due;
}
