/**
 * Tarkistettavat's question of old bank data: the oldest account that needs the person to connect again (core
 * `needsPerson`) and that no consent item of the viewer speaks for, from the same freshness `meta.freshness` tells, so
 * the page and the header agree. It goes when the account is up to date. No money rides on it.
 */
import { needsPerson } from "@banking/core";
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
  /** The bank itself asks the person to act at the bank. */
  bankAsks: boolean;
  /** The queue's own fields of every item. */
  rows?: { id: string; date: string; cents: number; name: string; text: string }[];
  rowCount?: number;
}

export const fetchItems = async (s: Services, userId: string, own: OwnView): Promise<FetchItem[]> => {
  const freshness = await viewerFreshness(s, userId, own.reads);
  const person = freshness && needsPerson(freshness);
  return person ? [{ kind: "fetch", id: `fetch:${person.id}`, cents: 0, accountName: person.name, at: person.lastSyncedAt, ageMs: person.ageMs, bankAsks: person.bankAsks }] : [];
};
