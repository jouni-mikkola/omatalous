/** What Aloitus reads of a member's own accounts, and the item of Tarkistettavat that opens it for an account that came later. */
import { accountDigits, newSetupAccounts, type SetupAccountInput, setupQuestions, type UserMark } from "@banking/core";
import type { Services } from "./context.ts";
import type { RequestReads } from "./request-reads.ts";
import { usesWithTraces } from "./visible-accounts.ts";

/** The member's own accounts with the use the server worked out of each, and the member's marks. */
export async function setupAccounts(s: Services, userId: string, reads: RequestReads): Promise<{ asked: SetupAccountInput[]; marks: UserMark[] }> {
  const repo = s.finance(userId);
  const accounts = await repo.listAccounts();
  const [{ uses }, marks] = await Promise.all([usesWithTraces(s, userId, accounts, reads), repo.listMarks()]);
  const asked = accounts.flatMap((a) => {
    const use = uses.get(a.id)?.use;
    return use ? [{ id: a.id, name: a.name, bank: a.bank, digits: accountDigits(a), type: a.type, balanceCents: a.balanceCents, use }] : [];
  });
  return { asked, marks };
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

export async function setupItems(s: Services, userId: string, reads: RequestReads): Promise<SetupItem[]> {
  const { asked, marks } = await setupAccounts(s, userId, reads);
  const accounts = newSetupAccounts(setupQuestions(userId, asked, [], 0, marks).accounts);
  return accounts.length ? [{ kind: "setup", id: "setup", cents: 0, accounts }] : [];
}
