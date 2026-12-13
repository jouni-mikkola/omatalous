/**
 * Tarkistettavat's question of old bank data: the oldest account that needs the person to connect again (core
 * `needsPerson`) and that no consent item of the viewer speaks for, from the same freshness `meta.freshness` tells, so
 * the page and the header agree. It goes when the account is up to date. No money rides on it.
 */
import { connectionHealth, type HealthRun, needsPerson } from "@banking/core";
import type { SyncRun } from "../db/rows.ts";
import type { Services } from "./context.ts";
import { viewerFreshness } from "./freshness.ts";
import type { OwnView } from "./review-own.ts";

export interface FetchItem {
  kind: "fetch";
  id: string;
  cents: number;
  accountName: string;
  /** When the account was last fetched (ISO time). */
  at: string;
  ageMs: number;
  shared: boolean;
  /** The bank itself asks the person to act at the bank. */
  bankAsks: boolean;
  /** The queue's own fields of every item. */
  rows?: { id: string; date: string; cents: number; name: string; text: string }[];
  rowCount?: number;
}

/** The viewer's two newest finished fetch runs, newest first (`meta.lastRuns`). A run still going says nothing yet. */
export const lastRunsOf = (runs: readonly SyncRun[]): HealthRun[] => runs.flatMap((r) => (r.status === "running" ? [] : [{ status: r.status, finishedAt: r.finishedAt }])).slice(0, 2);

export interface SyncFailingItem {
  kind: "sync_failing";
  id: string;
  cents: number;
  /** When the newest failed run ended (ISO time). */
  at: string;
  rows?: { id: string; date: string; cents: number; name: string; text: string }[];
  rowCount?: number;
}

/** The question of a fetch that failed twice in a row (core `connectionHealth`). It goes when a run does not fail. */
export const syncFailingItems = async (s: Services, userId: string): Promise<SyncFailingItem[]> =>
  connectionHealth(lastRunsOf(await s.finance(userId).listSyncRuns(3))).map((h) => ({ kind: "sync_failing", id: h.id, cents: 0, at: h.lastAt }));

export const fetchItems = async (s: Services, userId: string, own: OwnView): Promise<FetchItem[]> => {
  const freshness = await viewerFreshness(s, userId, own.reads);
  const person = freshness && needsPerson(freshness);
  return person ? [{ kind: "fetch", id: `fetch:${person.id}`, cents: 0, accountName: person.name, shared: person.shared, at: person.lastSyncedAt, ageMs: person.ageMs, bankAsks: person.bankAsks }] : [];
};
