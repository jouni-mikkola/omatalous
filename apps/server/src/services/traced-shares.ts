import { balanceDayOf, dayNumber, isUserOwner, type PaidOf, paidRows, type Part, partCents, type RowShare } from "@banking/core";
import { accountKey } from "../db/household-repo.ts";
import { todayIn } from "../platform/config.ts";
import type { ScopeAccount } from "./analysis.ts";
import type { Services } from "./context.ts";
import { settledTrace, sharesOf, type SettledTrace } from "./money-trace.ts";

/** The local day a time stands for: the books count local days, so a balance given at 1.30 already holds that morning's rows. */
export function localDay(s: Services, at: string | null): string | null {
  const when = at ? new Date(at) : null;
  return when && !Number.isNaN(when.getTime()) ? todayIn(s.instance.current.timezone, when) : null;
}

/**
 * The balance of a traced account in the own view, as of the day its balance stands for: what the viewer's own lots come
 * to and their part of the rest (the lots nobody owns, less what the account owes its own spending), less what the rows
 * booked after that day moved for them.
 */
function tracedBalance(t: SettledTrace, userId: string, part: Part, day: number, shares: ReadonlyMap<string, RowShare>): number {
  const mine = `u:${userId}`;
  const lots = t.trace.lots.reduce((sum, l) => (l.owner === mine ? sum + l.cents : sum), 0);
  const loose = t.trace.lots.reduce((sum, l) => (isUserOwner(l.owner) ? sum : sum + l.cents), 0) - t.trace.creditCents;
  const later = t.trace.rows.reduce((sum, r) => (r.day > day && !r.pending ? sum + (r.ids.length ? (shares.get(r.ids[0]!)?.cents ?? 0) : 0) : sum), 0);
  return lots + partCents(loose, part) - later;
}

/** The traced accounts of the own view: the viewer's cents of their rows and each one's balance. An account whose trace is gone counts by its part. */
export async function tracedShares(s: Services, userId: string, accounts: readonly ScopeAccount[], today: string): Promise<{ accounts: ScopeAccount[]; shares: Map<string, RowShare>; paid: Map<string, PaidOf> }> {
  const shares = new Map<string, RowShare>();
  const paid = new Map<string, PaidOf>();
  const counted = await Promise.all(
    accounts.map(async (a): Promise<ScopeAccount> => {
      const t = a.traced && a.part ? await settledTrace(s, accountKey(a)) : null;
      if (!t || !a.part) {
        const { traced: _traced, ...rest } = a;
        return rest;
      }
      const own = sharesOf(t, userId, a.part);
      for (const [id, share] of own) shares.set(id, share);
      for (const [id, evidence] of paidRows(t.trace.rows, `u:${userId}`)) paid.set(id, evidence);
      return { ...a, tracedCents: tracedBalance(t, userId, a.part, dayNumber(balanceDayOf(localDay(s, a.balanceAt), today)), own) };
    }),
  );
  return { accounts: counted, shares, paid };
}
