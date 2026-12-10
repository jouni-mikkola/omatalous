/** What Aloitus reads of a member's own accounts, and the item of Tarkistettavat that opens it for an account that came later. */
import { accountDigits, newSetupAccounts, type SetupAccountInput, setupQuestions, type UserMark } from "@banking/core";
import type { Services } from "./context.ts";
import type { RequestReads } from "./request-reads.ts";
import { visibleTo } from "./visible-accounts.ts";

/** The member's own accounts with the use the server worked out of each: the request's one read of the accounts and their uses. */
export async function setupAccounts(s: Services, userId: string, reads: RequestReads): Promise<SetupAccountInput[]> {
  const { own, uses } = await visibleTo(s, userId, reads);
  return own.flatMap((a) => {
    const use = uses.get(a.id)?.use;
    return use ? [{ id: a.id, name: a.name, bank: a.bank, digits: accountDigits(a), type: a.type, balanceCents: a.balanceCents, use }] : [];
  });
}

/** An account that came after Aloitus was gone through (core `newSetupAccounts`): Tarkistettavat opens Aloitus at it. */
export interface SetupItem {
  kind: "setup";
  id: string;
  cents: number;
  /** The names of the accounts nobody has said the use of. */
  accounts: string[];
  rows?: { id: string; date: string; cents: number; name: string; text: string }[];
  rowCount?: number;
}

/** `marks`: the member's marks as the queue read them already, so the item costs the queue no read of its own. */
export async function setupItems(s: Services, userId: string, reads: RequestReads, marks: readonly Pick<UserMark, "subject" | "mark">[]): Promise<SetupItem[]> {
  const accounts = newSetupAccounts(setupQuestions(userId, await setupAccounts(s, userId, reads), [], 0, marks).accounts);
  return accounts.length ? [{ kind: "setup", id: "setup", cents: 0, accounts }] : [];
}
