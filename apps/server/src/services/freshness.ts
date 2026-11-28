/**
 * How old the household's bank figures are (core `bank-freshness.ts`), read for `meta.freshness`: the viewer's own
 * connected accounts and the accounts shared with them. Of another member's account only the name, the time of its last
 * fetch and the state of its consent are read.
 */
import { type BankFreshness, bankFreshness, type FreshnessAccount } from "@banking/core";
import { readFetchProblems } from "../connectors/fetch-problems.ts";
import type { Connection, StoredAccount } from "../db/rows.ts";
import { connectionView } from "./accounts.ts";
import type { Services } from "./context.ts";

export async function freshnessOf(s: Services, userId: string, own: readonly StoredAccount[], shared: readonly StoredAccount[], connections: readonly Connection[]): Promise<BankFreshness | null> {
  const today = s.today();
  const timezone = s.instance.current.timezone;
  const problems = await readFetchProblems(s, userId);
  const sharedConnections = await s.household.connectionsOf(shared.flatMap((a) => (a.connectionId ? [a.connectionId] : [])));
  const all = [...connections, ...sharedConnections];
  const read = (a: StoredAccount, isShared: boolean): FreshnessAccount[] => {
    const conn = all.find((c) => c.id === a.connectionId);
    if (!conn || !a.externalId || !a.lastSyncedAt) return [];
    const view = connectionView(conn, today, timezone, [a], all);
    const problem = !isShared && Object.hasOwn(problems, a.id) ? problems[a.id]!.kind : null;
    return [{ id: a.id, name: a.name, lastSyncedAt: a.lastSyncedAt, shared: isShared, consentEnded: view.state !== "active", daysLeft: view.daysLeft, problem }];
  };
  // the stored times are the machine's clock, so the age is too (s.now() can be a test's)
  return bankFreshness([...own.flatMap((a) => read(a, false)), ...shared.flatMap((a) => read(a, true))], s.instance.current.syncHours, Date.now());
}
