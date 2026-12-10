/**
 * The choices HoldingPanels makes about its rows: which accounts and which cards need their number to be told apart, how a
 * card is named, and the figure and address of a row. The name of the figure the block sums up is `components/net-label.ts`.
 * No sum is made here: every total is core's.
 */
import { cardName } from "@banking/core";
import { query } from "../../../api.ts";
import { money, moneyIn } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { DashboardData } from "../../../types.ts";

type Answer = DashboardData["holdings"];

/** The types an account has, in the order the groups of the accounts stand. */
export const ACCOUNT_TYPES = ["checking", "savings", "other"] as const;

/** A figure of the answer, or the dash for one the bank did not give. */
export const figure = (cents: number | null, foreign?: { currency: string; cents: number } | null): string =>
  foreign ? moneyIn(foreign.cents, foreign.currency) : cents === null ? "–" : money(cents);

/** An account's rows in Tapahtumat for the running month, as a bank's account page opens; the reader can change the period there. */
export const accountRows = (id: string, today: string): string => `#/transactions${query({ accountId: id, from: `${today.slice(0, 7)}-01`, to: today })}`;

/**
 * The accounts that share their name with another, by the last four characters of their number: account id to mask.
 * Names are compared without case and extra spaces. An account with a name of its own, or without a number, is not in it.
 */
export function maskedNames(accounts: readonly Pick<Answer["accounts"][number], "id" | "name" | "mask">[]): Map<string, string> {
  const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
  const count = new Map<string, number>();
  for (const a of accounts) count.set(key(a.name), (count.get(key(a.name)) ?? 0) + 1);
  return new Map(accounts.flatMap((a) => (a.mask && (count.get(key(a.name)) ?? 0) > 1 ? [[a.id, a.mask] as const] : [])));
}

/**
 * The cards that share their name (as `cardName` gives it), by the last four characters of the number the bank gave
 * ("•••• 1234" gives "1234"): card id to mask, as `maskedNames` makes it for accounts.
 */
export function cardMasks(cards: readonly Pick<Answer["cards"][number], "id" | "name" | "mask">[]): Map<string, string> {
  return maskedNames(cards.map((c) => ({ id: c.id, name: cardName(c.name), mask: c.mask?.slice(-4) ?? null })));
}

/** The word of a debt that is dear: only Kallis and Erittäin kallis are told, a cheaper class or a cost core cannot tell says nothing. */
export function dearWord(costClass: Answer["loans"][number]["costClass"]): string | null {
  if (costClass === "dear") return t("holdings.class_dear");
  return costClass === "very_dear" ? t("holdings.class_very_dear") : null;
}

/** The words under a tick beside a balance: the line of Asetukset > Tilit, with "ei täsmää" where the rows differ; none where it cannot be told. */
export function reconcileTitle(state: "ok" | "diff" | "unknown"): string | null {
  if (state === "unknown") return null;
  return state === "ok" ? t("holdings.reconciles") : t("holdings.not_reconciles");
}
