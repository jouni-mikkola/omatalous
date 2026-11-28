import { type BankFreshness, needsPerson } from "@banking/core";
import { dateTime, localDay } from "./format.ts";
import { t } from "./text.ts";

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

/** "alle tunnin" and "tunnin" for the first hour (an account whose fetch was refused is old at any age), "14 tuntia" up to two days, then whole days. */
export function ageText(ageMs: number): string {
  const hours = Math.floor(ageMs / HOUR_MS);
  if (hours < 1) return t("sync.age_under_hour");
  if (hours === 1) return t("sync.age_hour");
  return hours < 48 ? t("sync.age_hours", { count: hours }) : t("sync.age_days", { count: Math.floor(hours / 24) });
}

/** The quiet line of Yhteenveto: when the oldest account was last fetched. Null before any account was fetched. */
export function stampText(freshness: BankFreshness | null, now: Date): string | null {
  return freshness ? t("sync.updated", { stamp: stamp(freshness.oldest.lastSyncedAt, now) }) : null;
}

/**
 * The foot of the page while a fetch runs or the bank holds the next one back, else null.
 */
export function footText(answer: OpenSync | null, now: Date): string | null {
  if (!answer) return null;
  const { state, nextAt } = answer;
  if (state === "running") return t("sync.running");
  if (state !== "limited") return null;
  return nextAt ? t("sync.next", { stamp: stamp(nextAt, now) }) : t("sync.no_next");
}

/**
 * The one notice about how old the figures are: none while they are current. `late` waits for a fetch and offers Hae nyt
 * unless the bank holds the next one back (`limited`; the foot says until when); `action` needs the person to connect
 * again and names the oldest account that needs it and that no consent notice speaks for (`needsPerson`). A fetch that
 * failed before any account was ever fetched is late.
 */
export interface FreshnessNotice {
  kind: "late" | "action";
  text: string;
  limited: boolean;
}

export function freshnessNotice(freshness: BankFreshness | null, answer: OpenSync | null, now: Date): FreshnessNotice | null {
  const limited = answer?.state === "limited";
  if (!freshness) return answer?.state === "failed" ? { kind: "late", text: t("sync.failed"), limited } : null;
  const person = needsPerson(freshness);
  if (person) return { kind: "action", text: t(person.bankAsks ? "sync.action_bank" : "sync.action", { name: person.name, age: ageText(person.ageMs) }), limited };
  const late = freshness.accounts.find((a) => a.state === "late");
  return late ? { kind: "late", text: t("sync.late", { name: late.name, stamp: stamp(late.lastSyncedAt, now) }), limited } : null;
}

/** The page asks when it was never asked, or the last question is a minute old. */
export function shouldAsk(lastAskedMs: number | null, nowMs: number): boolean {
  return lastAskedMs === null || nowMs - lastAskedMs >= 60_000;
}

export const RUNNING_RETRY_MS = 3000;
export const RUNNING_RETRIES = 40;
