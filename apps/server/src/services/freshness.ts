/**
 * How old the household's bank figures are (core `bank-freshness.ts`), read for `meta.freshness`: the viewer's own
 * connected accounts and the accounts shared with them. Of another member's account only the name, the time of its last
 * fetch and the state of its consent are read.
 */
import { type BankFreshness, bankFreshness, type FreshnessAccount } from "@banking/core";
import { type FetchProblem, readFetchProblems } from "../connectors/fetch-problems.ts";
import type { Connection, StoredAccount } from "../db/rows.ts";
import { connectionView } from "./accounts.ts";
import type { Services } from "./context.ts";
import type { RequestReads } from "./request-reads.ts";
import { visibleTo } from "./visible-accounts.ts";

/**
 * The viewer's freshness as the review queue reads it. The accounts, the shared accounts and the connections are the
 * request's own reads (`reads`), so the queue does not read them again.
 */
export async function viewerFreshness(s: Services, viewerId: string, reads: RequestReads): Promise<BankFreshness | null> {
  const { own, shared } = await visibleTo(s, viewerId, reads);
  const [connections, problems] = await Promise.all([connectionsOnce(s, viewerId, reads), readFetchProblems(s, viewerId)]);
  const views = own.map((a) => ({ ...a, problem: Object.hasOwn(problems, a.id) ? problems[a.id]! : null }));
  return freshnessOf(s, viewerId, views, shared, connections);
}

/** The viewer's connections, read once for a request. */
export const connectionsOnce = (s: Services, viewerId: string, reads: RequestReads): Promise<Connection[]> => reads.once("connections", viewerId, () => s.finance(viewerId).listConnections());

/** `own` come from `accountsView`, which carries each account's problem. */
export async function freshnessOf(s: Services, viewerId: string, own: readonly (StoredAccount & { problem: FetchProblem | null })[], shared: readonly StoredAccount[], connections: readonly Connection[]): Promise<BankFreshness | null> {
  const today = s.today();
  const timezone = s.instance.current.timezone;
  const sharedConnections = await s.household.connectionsOf(viewerId, shared.flatMap((a) => (a.connectionId ? [a.connectionId] : [])));
  const all = [...connections, ...sharedConnections];
  const read = (a: StoredAccount & { problem?: FetchProblem | null }, isShared: boolean): FreshnessAccount[] => {
    const conn = all.find((c) => c.id === a.connectionId);
    if (!conn || !a.externalId || !a.lastSyncedAt) return [];
    const view = connectionView(conn, today, timezone, [a], all);
    // a consent the user removed on purpose needs nothing, unless a newer one replaced it and left this account behind
    if (view.state === "removed" && !view.replaced) return [];
    const problem = !isShared ? (a.problem?.kind ?? null) : null;
    return [{ id: a.id, name: a.name, lastSyncedAt: a.lastSyncedAt, shared: isShared, consentEnded: view.needsRenewal || view.state === "removed", leftOut: view.replaced, daysLeft: view.daysLeft, problem }];
  };
  return bankFreshness([...own.flatMap((a) => read(a, false)), ...shared.flatMap((a) => read(a, true))], s.instance.current.syncHours, s.now().getTime());
}
