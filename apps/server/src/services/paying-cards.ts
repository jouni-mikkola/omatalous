/**
 * The cards that paid from an account, for the accounts of a view: a bank that names the paying card on a row (its last
 * four digits) tells which cards use the account and when each paid last. On a joint account that is who paid; on any
 * account it dates a change of card. Read-only; an account whose bank names no card has none.
 */
import type { AnalysisContext } from "@banking/core";
import type { StoredAccount } from "../db/rows.ts";
import type { Services } from "./context.ts";
import { memoOn } from "./context-memo.ts";

export interface PayingCard {
  /** The last four digits of the card's number. */
  card: string;
  rows: number;
  firstDay: string;
  lastDay: string;
}

type Seen = Pick<StoredAccount, "id" | "userId">;

/**
 * Per account given, its cards, newest first; an account with none is not in the map. The caller hands over only
 * accounts the viewer may see, and each account's rows are read as its owner's. Kept beside the context of the request
 * until the data version of an owner changes.
 */
export async function payingCardsOf(s: Services, accounts: readonly Seen[], ctx: AnalysisContext): Promise<ReadonlyMap<string, PayingCard[]>> {
  const version = await s.settings.dataVersionOf([...new Set(accounts.map((a) => a.userId))]);
  const slot = memoOn(ctx, "paying-cards", [accounts.map((a) => a.id).sort(), version], () => ({ answer: undefined as Map<string, PayingCard[]> | undefined }));
  return (slot.answer ??= await read(s, accounts));
}

async function read(s: Services, accounts: readonly Seen[]): Promise<Map<string, PayingCard[]>> {
  const out = new Map<string, PayingCard[]>();
  for (const userId of new Set(accounts.map((a) => a.userId))) {
    const found = await s.finance(userId).payingCards(accounts.filter((a) => a.userId === userId).map((a) => a.id));
    for (const { accountId, ...card } of found) out.set(accountId, [...(out.get(accountId) ?? []), card]);
  }
  return out;
}
