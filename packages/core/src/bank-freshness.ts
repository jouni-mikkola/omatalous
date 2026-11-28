/**
 * Decision: whether the household can trust the bank figures it sees now, or must wait, or must act (connect again).
 * One definition of how old they are (ADR 0004), read by the server (`meta.freshness`) and the web. The age is the
 * oldest connected account's, not the last run's: a run that left every account out at the bank limit fetched nothing.
 */
import { WARN_DAYS } from "./consent-round.ts";

const HOUR_MS = 3600_000;
const DAY_HOURS = 24;

/** How far past the longest gap between sync hours the oldest account may be before the figures count as late (the bank's own lag and one retry). */
export const LATE_MARGIN_MS = 2 * HOUR_MS;

/** An account older than this needs the person, whatever the cause. */
export const ACTION_AGE_MS = 36 * HOUR_MS;

/**
 * The longest gap between two sync hours, round the clock. While the schedule runs the rows are never older. With fewer
 * than two sync hours the gap is a day.
 */
export function longestSyncGapMs(syncHours: readonly number[]): number {
  const hours = [...new Set(syncHours)].sort((a, b) => a - b);
  if (hours.length < 2) return DAY_HOURS * HOUR_MS;
  const gaps = hours.map((h, i) => hours[(i + 1) % hours.length]! - h + (i === hours.length - 1 ? DAY_HOURS : 0));
  return Math.max(...gaps) * HOUR_MS;
}

export type FreshnessState = "current" | "late" | "action";

/** A connected account as the definition reads it. A shared account of another member carries no `problem`. */
export interface FreshnessAccount {
  id: string;
  name: string;
  /** When its last complete fetch ended (ISO time). Accounts never fetched are not given. */
  lastSyncedAt: string;
  /** Another member's account, shared with the viewer. */
  shared: boolean;
  /** The consent no longer lets the app fetch (lapsed, broken, or removed and replaced by a newer consent that left the account behind). An account on a consent the user removed is not given. */
  consentEnded: boolean;
  /** The consent was removed and a newer one left this account behind. It counts as ended, but no consent item asks for it. */
  leftOut?: boolean;
  /** Days to the end of a consent still active, else null. */
  daysLeft: number | null;
  /** The last fetch's problem of the account: not linked and the bank's request to act need the person, any other waits. */
  problem: "not_linked" | "action_required" | "failed" | null;
}

export interface AccountFreshness {
  id: string;
  name: string;
  shared: boolean;
  /** A consent banner or queue item of the viewer already speaks for the account: its consent lapsed, broke or ends soon, and the viewer holds it. An account a replaced consent left out is not covered: only its own fetch item asks for it. */
  covered: boolean;
  /** The bank itself asks the person to act at the bank (the notice and the queue item say so). */
  bankAsks: boolean;
  state: FreshnessState;
  lastSyncedAt: string;
  ageMs: number;
}

export interface BankFreshness {
  /** The worst state among the accounts. */
  state: FreshnessState;
  /** The age of the oldest account. */
  ageMs: number;
  /** The longest gap between sync hours the states were judged by. */
  gapMs: number;
  /** The oldest account. */
  oldest: AccountFreshness;
  accounts: AccountFreshness[];
}

const RANK: Record<FreshnessState, number> = { current: 0, late: 1, action: 2 };

function stateOf(a: FreshnessAccount, ageMs: number, gapMs: number): FreshnessState {
  const ending = a.daysLeft !== null && a.daysLeft <= WARN_DAYS;
  if (a.consentEnded || ending || a.problem === "not_linked" || a.problem === "action_required" || ageMs > ACTION_AGE_MS) return "action";
  return ageMs > gapMs + LATE_MARGIN_MS ? "late" : "current";
}

/** Null when no connected account has been fetched. `nowMs` is passed in: core reads no clock. */
export function bankFreshness(accounts: readonly FreshnessAccount[], syncHours: readonly number[], nowMs: number): BankFreshness | null {
  const gapMs = longestSyncGapMs(syncHours);
  const judged = accounts
    .map((a): AccountFreshness => {
      const ageMs = Math.max(0, nowMs - Date.parse(a.lastSyncedAt));
      return { id: a.id, name: a.name, shared: a.shared, covered: !a.shared && ((a.consentEnded && !a.leftOut) || (a.daysLeft !== null && a.daysLeft <= WARN_DAYS)), bankAsks: a.problem === "action_required", state: stateOf(a, ageMs, gapMs), lastSyncedAt: a.lastSyncedAt, ageMs };
    })
    .filter((a) => Number.isFinite(a.ageMs))
    .sort((x, y) => y.ageMs - x.ageMs);
  const oldest = judged[0];
  if (!oldest) return null;
  const state = judged.reduce<FreshnessState>((worst, a) => (RANK[a.state] > RANK[worst] ? a.state : worst), "current");
  return { state, ageMs: oldest.ageMs, gapMs, oldest, accounts: judged };
}

/** The oldest account that needs the person and that no consent of theirs speaks for, else null. Accounts are oldest first. */
export const needsPerson = (f: BankFreshness): AccountFreshness | null => f.accounts.find((a) => a.state === "action" && !a.covered) ?? null;
