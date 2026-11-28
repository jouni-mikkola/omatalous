/**
 * A member opens the app: if their rows are older than the gap between the scheduled fetches (the sync hours of the
 * instance settings), a fetch of their own connections starts in the background, inside what the bank allows. The
 * answer is at once and never waits for the bank, and the app shows what it has stored before any fetch ends.
 */
import { longestSyncGapMs } from "@banking/core";
import { hourIn } from "../platform/config.ts";
import { logFault } from "../platform/errors.ts";
import type { Services } from "../services/context.ts";
import { accountKey } from "../db/household-repo.ts";
import { accountsAtLimit, rateLimitedUntil } from "./bank-limit.ts";
import { syncLockHeld } from "./sync-lock.ts";
import { syncUser } from "./sync.ts";
import type { UserHeaders } from "./types.ts";

/** The trigger of an open that carried the member's headers; any other trigger is a fetch without them. */
const WITH_HEADERS = "open";
const WITHOUT_HEADERS = "open-bare";
/** A failed or partial run is tried again by an open once it is this old, inside what the bank allows. */
const RETRY_DELAY_MS = 30 * 60_000;

interface OpenAnswer {
  state: "none" | "fresh" | "partial" | "running" | "limited" | "failed";
  lastAt: string | null;
  inserted: number;
  nextAt: string | null;
}

/** The start of the next sync hour as an ISO time, or null when there is none. Looked for on a quarter-hour grid, which every time zone's hours fall on. */
function nextSyncHour(s: Services, now: Date): string | null {
  const { timezone, syncHours } = s.instance.current;
  if (!syncHours.length) return null;
  const step = 15 * 60_000;
  let t = Math.floor(now.getTime() / step) * step + step;
  for (let i = 0; i < 24 * 4 + 1; i++, t += step) {
    const hour = hourIn(timezone, new Date(t));
    if (syncHours.includes(hour) && hourIn(timezone, new Date(t - step)) !== hour) return new Date(t).toISOString();
  }
  return null;
}

/**
 * `userHeaders` give the member's Psu headers (psu.ts), or are null when the request cannot give the default pair. A fetch
 * with them counts as made with the user present: only the half hour limits it; an account whose bank asks for more than
 * the request can give is counted as one without (sync.ts). One without them is started only while one of the member's
 * accounts has room for it (bank-limit.ts counts per account); the fetch itself leaves out the ones that have none.
 */
export async function openSync(s: Services, userId: string, userHeaders: UserHeaders | null): Promise<OpenAnswer> {
  const repo = s.finance(userId);
  if (!(await repo.listConnections()).some((c) => c.status === "active")) return { state: "none", lastAt: null, inserted: 0, nextAt: null };

  // the stored times are the machine's clock, so ages are too (s.now() is the household's clock and can be a test's)
  const now = Date.now();
  const runs = await repo.listSyncRuns(200);
  const finished = runs.filter((r) => r.status !== "running" && r.finishedAt);
  const newest = finished[0];
  const lastAt = finished.find((r) => r.status !== "failed")?.finishedAt ?? null;
  const answer = (state: OpenAnswer["state"], extra: Partial<OpenAnswer> = {}): OpenAnswer => ({ state, lastAt, inserted: 0, nextAt: null, ...extra });
  const limited = () => answer("limited", { nextAt: nextSyncHour(s, s.now()) });

  // a fetch may work longer than the lock lives, so a run is running while its lock is held and renewed, not by its age
  if (runs.some((r) => r.status === "running") && (await syncLockHeld(s.settings, `sync_lock:${userId}`))) return answer("running");
  // how old the newest fetch and each account may be before an open starts another: the longest gap between sync hours (core bank-freshness.ts)
  const fresh = longestSyncGapMs(s.instance.current.syncHours);
  const age = newest ? now - Date.parse(newest.finishedAt!) : Infinity;
  // a run that left accounts out at the bank limit says ok and fetched nothing, so the accounts' own times count too (written with s.now())
  const live = new Set((await repo.listConnections()).filter((c) => c.status === "active").map((c) => c.id));
  const own = (await repo.listAccounts()).filter((a) => a.externalId && a.connectionId !== null && live.has(a.connectionId));
  const accountsOld = own.some((a) => a.lastSyncedAt !== null && s.now().getTime() - Date.parse(a.lastSyncedAt) >= fresh);
  if (newest && newest.status === "ok" && age < fresh && !accountsOld) return answer("fresh", { lastAt: newest.finishedAt, inserted: newest.inserted });
  if (newest?.status === "partial" && age < RETRY_DELAY_MS) return answer("partial", { lastAt: newest.finishedAt, inserted: newest.inserted });
  if (await rateLimitedUntil(s, userId)) return limited();
  // a run that just ended is not repeated at once, whatever it left behind
  if (newest && age < RETRY_DELAY_MS) return newest.status === "failed" ? answer("failed") : answer("fresh", { lastAt: newest.finishedAt, inserted: newest.inserted });

  if (!userHeaders) {
    const keys = own.map(accountKey);
    if (keys.length && (await accountsAtLimit(s, keys, WITHOUT_HEADERS)).size === new Set(keys).size) return limited();
  }

  syncUser(s, userId, userHeaders ? WITH_HEADERS : WITHOUT_HEADERS, userHeaders ?? undefined).catch((err) => logFault("fetch at open failed:", err));
  return answer("running");
}
