import type { BankFreshness } from "@banking/core";
import { dateTime, localDay } from "./format.ts";
import { t, tn } from "./text.ts";

/** What `POST /api/sync/open` answers: whether rows were fetched when the app was opened, and when. */
export type OpenSync = {
  state: "none" | "fresh" | "partial" | "running" | "limited" | "failed";
  lastAt: string | null;
  inserted: number;
  nextAt: string | null;
};

/**
 * Whether the open page must stay as it is while rows arrive: a field or dialog has focus, or a view that holds what
 * the household picked (`data-keeps-page`, the preview and result of a bank, card or data file, and loans read from a file) is on screen.
 */
export function holdsPage(doc: Document): boolean {
  const at = doc.activeElement;
  return !!at?.closest("input, textarea, select, dialog[open]") || !!doc.querySelector("dialog[open], [data-keeps-page]");
}

/** A time as the page reads it: "23.10. klo 18.02", with the year when it is not this year. */
const stamp = (iso: string, now: Date): string => dateTime(iso, localDay(now.toISOString()));

const HOUR_MS = 3600_000;

/** "14 tuntia" up to two days, then whole days. */
export function ageText(ageMs: number): string {
  const hours = Math.floor(ageMs / HOUR_MS);
  if (hours < 48) return tn(hours, "sync.age_hours_one", "sync.age_hours_many");
  const days = Math.floor(hours / 24);
  return tn(days, "sync.age_days_one", "sync.age_days_many");
}

/** The account that needs the person first: the oldest one in the state `action`, else the oldest. */
export const worstAccount = (f: BankFreshness) => f.accounts.find((a) => a.state === "action") ?? f.oldest;

/** Whether old data is a queue item and a count of the header: the state is `action` and no due consent speaks for it. */
export const fetchItemNeeded = (freshness: BankFreshness | null | undefined, consentDue: boolean): freshness is BankFreshness => freshness?.state === "action" && !consentDue;

/** The quiet line every page carries: when the oldest account was last fetched. Null before any account was fetched. */
export function stampText(freshness: BankFreshness | null, now: Date): string | null {
  return freshness ? t("sync.updated", { stamp: stamp(freshness.oldest.lastSyncedAt, now) }) : null;
}

/**
 * The foot of the page while a fetch runs or the bank holds the next one back, else null. The limit carries the time of
 * the last fetch, as the figures are then older than the reader expects.
 */
export function footText(answer: OpenSync | null, now: Date): string | null {
  if (!answer) return null;
  const { state, lastAt, nextAt } = answer;
  if (state === "running") return t("sync.running");
  if (state !== "limited") return null;
  const limit = nextAt ? t("sync.next", { stamp: stamp(nextAt, now) }) : t("sync.no_next");
  return lastAt ? t("sync.limited", { updated: t("sync.updated", { stamp: stamp(lastAt, now) }), limit }) : limit;
}

/**
 * The one notice about how old the figures are: none while they are current. `late` waits for a fetch and offers Hae nyt
 * unless the bank holds the next one back (`limited`; the foot says until when); `action` needs the person to connect
 * again and names the oldest account that needs it. A fetch that failed before any account was ever fetched is late.
 */
export interface FreshnessNotice {
  kind: "late" | "action";
  text: string;
  limited: boolean;
}

export function freshnessNotice(freshness: BankFreshness | null, answer: OpenSync | null, now: Date): FreshnessNotice | null {
  const limited = answer?.state === "limited";
  if (!freshness) return answer?.state === "failed" ? { kind: "late", text: t("sync.failed"), limited } : null;
  if (freshness.state === "action") {
    const worst = worstAccount(freshness);
    return { kind: "action", text: t("sync.action", { name: worst.name, age: ageText(worst.ageMs) }), limited };
  }
  if (freshness.state === "late") return { kind: "late", text: t("sync.late", { name: freshness.oldest.name, stamp: stamp(freshness.oldest.lastSyncedAt, now) }), limited };
  return null;
}

/** The page asks when it was never asked, or the last question is a minute old. */
export function shouldAsk(lastAskedMs: number | null, nowMs: number): boolean {
  return lastAskedMs === null || nowMs - lastAskedMs >= 60_000;
}

export const RUNNING_RETRY_MS = 3000;
export const RUNNING_RETRIES = 40;
