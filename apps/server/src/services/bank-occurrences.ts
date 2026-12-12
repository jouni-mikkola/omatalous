import type { RawTransaction } from "@banking/core";
import { type FinanceRepo, rowSignature, type StoredParty } from "../db/finance-repo.ts";
import { stableId } from "../platform/ids.ts";

type Entry = { r: RawTransaction; id: string };
type Group = { rows: Entry[]; ids: string[]; prefix: string };

/**
 * An external reference can occur more than once. Its occurrence numbers are persistent once assigned:
 * the member's notes and categories belong to the purchase, not to the order of the next answer.
 * Reserve exact matches before settling changed rows, even when only one of a pair is returned.
 */
function assign(group: Group, known: Map<string, StoredParty>): void {
  const available = new Map<string, StoredParty>();
  for (const id of group.ids) {
    const saved = known.get(id);
    if (saved) available.set(id, saved);
  }
  if (!available.size) return;
  let remaining = group.rows;
  type Key = Pick<RawTransaction, "bookingDate" | "amountCents" | "counterparty" | "description" | "reference" | "counterpartyIban">;
  const match = (key: (t: Key) => string) => {
    const buckets = new Map<string, string[]>();
    for (const saved of available.values()) {
      const k = key(saved);
      const bucket = buckets.get(k);
      if (bucket) bucket.push(saved.id);
      else buckets.set(k, [saved.id]);
    }
    for (const ids of buckets.values()) ids.reverse();
    remaining = remaining.filter((entry) => {
      const id = buckets.get(key(entry.r))?.pop();
      if (!id) return true;
      entry.id = id;
      available.delete(id);
      return false;
    });
  };
  match((t) => JSON.stringify([t.bookingDate, t.amountCents, t.counterparty, t.description, t.reference, t.counterpartyIban]));
  if (remaining.length) match((t) => JSON.stringify([t.bookingDate, t.amountCents, t.counterparty]));
  if (remaining.length) match((t) => JSON.stringify([t.bookingDate, t.amountCents]));
  if (remaining.length) match((t) => JSON.stringify([t.bookingDate, t.counterparty, t.description, t.reference]));
  // Changed purchases take the remaining numbers in their original order. New occurrences follow.
  const free = [...available.keys(), ...group.ids.filter((id) => !known.has(id))];
  for (const [i, entry] of remaining.entries()) entry.id = free[i]!;
}

/**
 * The date window may contain only a later occurrence. Look up the missing numbers by id, in batches, until
 * the first unused number. The common case (one unchanged row) costs no additional database read.
 */
export async function retainBankIds(repo: FinanceRepo, accountId: string, entries: Entry[], existing: StoredParty[], pending: StoredParty[]): Promise<void> {
  const known = new Map([...existing, ...pending].map((s) => [s.id, s]));
  const groups = new Map<string, Group>();
  for (const entry of entries) {
    const r = entry.r;
    if (!r.externalId) continue;
    const prefix = `${accountId}|${r.status}|x|${r.externalId}|`;
    const group = groups.get(prefix);
    if (group) group.rows.push(entry);
    else groups.set(prefix, { rows: [entry], ids: [], prefix });
  }
  let todo: Group[] = [];
  for (const group of groups.values()) {
    const first = group.rows[0]!;
    const saved = known.get(first.id);
    if (group.rows.length === 1 && saved && saved.signature === rowSignature({ ...first.r, merchant: saved.merchant })) continue;
    todo.push(group);
  }
  while (todo.length) {
    const missing: string[] = [];
    for (const g of todo) {
      const end = g.ids.length ? g.ids.length * 2 : g.rows.length + 1;
      for (let i = g.ids.length; i < end; i++) {
        const id = stableId(g.prefix + i);
        g.ids.push(id);
        if (g.rows[0]!.r.status === "booked" && !known.has(id)) missing.push(id);
      }
    }
    if (missing.length) {
      for (const saved of await repo.bookedByIds(accountId, missing)) {
        known.set(saved.id, saved);
        existing.push(saved);
      }
    }
    todo = todo.filter((group) => {
      if (known.has(group.ids.at(-1)!)) return true;
      assign(group, known);
      return false;
    });
  }
}
