/**
 * "Täsmää pankin saldoon" for the accounts of a view: the stored rows of each account against the balances the bank sent
 * (`reconcile`, core), and against the running balance the bank sends with each row where it sends one
 * (`rowBalanceChain`, core). Read-only, worked out on every read and never stored. The answer is for an account the viewer
 * sees, from that account row's own rows and history and the whole account's balances and rows in another currency.
 */
import { type AnalysisContext, type BalanceInput, compactReconcile, reconcile, type ReconcileBalance, type ReconcileResult, rowBalanceChain, withRowChain } from "@banking/core";
import { accountKey } from "../db/household-repo.ts";
import type { StoredAccount } from "../db/rows.ts";
import type { Services } from "./context.ts";
import { memoOn } from "./context-memo.ts";

type Seen = Pick<StoredAccount, "id" | "userId" | "identity" | "type" | "currency">;

/** The balances of a view with what the bank's balances prove of each account's rows, for the figures that say which part of them is unproven. */
export function withProof(balances: readonly BalanceInput[], reconciled: ReadonlyMap<string, ReconcileResult | null>): BalanceInput[] {
  return balances.map((b) => {
    const proof = reconciled.get(b.id);
    return proof ? { ...b, proof: { status: proof.status, reason: proof.reason } } : b;
  });
}

/**
 * Per account given, its result, or null for one that is not reconciled (a card, a loan, another currency). The caller
 * hands over only accounts the viewer may see: the rows of an account shared with the viewer are read as the owner's.
 * With the context of the request the answer is kept beside it until the day, the data versions of the accounts' owners
 * or a record of these accounts' balances and history change; the caller reads it and never changes it.
 */
export async function reconcileOf(s: Services, viewerId: string, accounts: readonly Seen[], ctx?: AnalysisContext): Promise<Map<string, ReconcileResult | null>> {
  if (!ctx) return reconcileNow(s, viewerId, accounts);
  const ids = accounts.map((a) => a.id).sort();
  const [version, stamp] = await Promise.all([s.settings.dataVersionOf([viewerId, ...accounts.map((a) => a.userId)]), s.finance(viewerId).recordStamp([...new Set(accounts.map(accountKey))], ids)]);
  const slot = memoOn(ctx, "reconcile", [viewerId, ids, s.today(), version, stamp], () => ({ answer: undefined as Map<string, ReconcileResult | null> | undefined }));
  return (slot.answer ??= await reconcileNow(s, viewerId, accounts));
}

async function reconcileNow(s: Services, viewerId: string, accounts: readonly Seen[]): Promise<Map<string, ReconcileResult | null>> {
  const out = new Map<string, ReconcileResult | null>();
  const repo = s.finance(viewerId);
  const keys = [...new Set(accounts.map(accountKey))];
  const [balances, foreign, asked] = await Promise.all([repo.balancesOf(keys), repo.foreignRowsOf(keys), repo.askedFromOf(accounts.map((a) => a.id))]);
  const today = s.today();
  const work = (a: Seen, rows: Parameters<typeof reconcile>[1], own: ReconcileBalance[], historyFrom: string | null, foreignDays: string[]) => {
    const result = reconcile(a, rows, own, { historyFrom, foreignDays, today });
    return result && compactReconcile(result);
  };
  /** The answer with the chain of the rows' own balances; an account that is not reconciled has neither. */
  const chained = async (a: Seen, result: ReconcileResult | null) => result && withRowChain(result, rowBalanceChain(await s.finance(a.userId).chainRows(a.id)));
  for (const a of accounts) {
    const key = accountKey(a);
    const own: ReconcileBalance[] = balances.filter((b) => b.key === key);
    // an account with fewer than two balances has no interval, so its rows are not read to say why
    if (own.length < 2) {
      out.set(a.id, await chained(a, work(a, [], own, null, [])));
      continue;
    }
    const from = own.reduce((day, b) => (b.referenceDate !== null && b.referenceDate < day ? b.referenceDate : day), own[0]!.day);
    const { rows, firstDay } = await s.finance(a.userId).bookedRowsFrom(a.id, from);
    out.set(a.id, await chained(a, work(a, rows, own, asked.get(a.id) ?? firstDay, foreign.filter((f) => f.accountKey === key).map((f) => f.bookingDate))));
  }
  return out;
}
