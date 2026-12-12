import { fold, type RawTransaction } from "@banking/core";
import { type FinanceRepo, rowSignature, type StoredParty } from "../db/finance-repo.ts";
import { stableId } from "../platform/ids.ts";

type Entry = { r: RawTransaction; id: string; bankReferenceKey?: string };
type Group = { rows: Entry[]; saved: Map<string, StoredParty>; prefix: string };

/** Index by account and bank reference, including when a hold becomes a booking. Keep the existing row ids. */
export const bankReferenceKey = (accountId: string, reference: string): string => stableId(JSON.stringify([accountId, reference]));

type Evidence = Pick<RawTransaction, "payingCard" | "reference" | "counterpartyIban" | "purchaseDate" | "counterpartyBusinessId">;
type Input = StoredParty | RawTransaction;

export function contentBase(r: Pick<Input, "bookingDate" | "amountCents" | "counterparty" | "description"> & { identityDescription?: string }): string {
  return `c|${r.bookingDate}|${r.amountCents}|${fold(r.counterparty ?? "")}|${fold(r.identityDescription ?? r.description ?? "")}`;
}

const evidenceFields = ["reference", "payingCard", "purchaseDate", "counterpartyIban", "counterpartyBusinessId", "balanceAfterCents", "valueDate", "mcc", "bankType", "bankTxnCode"] as const;

/** Strong identifiers first. Information that can be corrected (a balance or trade code) breaks ties only. */
export function similarities(a: Input, b: Input): number {
  let score = 0;
  for (const field of evidenceFields) score = score * 2 + Number(a[field] != null && a[field] === b[field]);
  return score;
}

export function compatibleEvidence(a: Evidence, b: Evidence): boolean {
  return (!a.payingCard || !b.payingCard || a.payingCard === b.payingCard)
    && (!a.purchaseDate || !b.purchaseDate || a.purchaseDate === b.purchaseDate)
    && (!a.counterpartyBusinessId || !b.counterpartyBusinessId || a.counterpartyBusinessId === b.counterpartyBusinessId)
    && (!a.reference || !b.reference || a.reference === b.reference)
    && (!a.counterpartyIban || !b.counterpartyIban || a.counterpartyIban === b.counterpartyIban);
}

/**
 * Reserve full matches before settling changed rows, even when only one of a pair is returned.
 * Merchant is derived and can change on an upgrade. It is not part of the bank's evidence.
 */
function assign({ rows, saved, prefix }: Group): void {
  if (!saved.size) return;
  const available = new Map(saved);
  const repeated = rows.length > 1 || saved.size > 1;
  let remaining = rows.filter((entry) => {
    const current = available.get(entry.id);
    if (!current || current.inputSignature !== rowSignature({ ...entry.r, merchant: "" })) return true;
    available.delete(entry.id);
    return false;
  });
  type Key = (t: Input) => string | null;
  const unique = (key: Key, items: Iterable<Input>) => {
    const seen = new Set<string>();
    const repeated = new Set<string>();
    for (const t of items) {
      const k = key(t);
      if (k === null) continue;
      if (seen.has(k)) repeated.add(k);
      seen.add(k);
    }
    return repeated;
  };
  // Uniqueness is across the entire answer and saved group. A partial fetch must not turn a generic
  // description shared by two purchases into evidence of a price correction for whichever was left.
  const match = (key: Key, once = false) => {
    if (!remaining.length || !available.size) return;
    const skip = once ? new Set([...unique(key, saved.values()), ...unique(key, rows.map((e) => e.r))]) : null;
    // Collapse identical candidates so even a long list of identical purchases needs just one comparison per row.
    const buckets = new Map<string, Map<string, StoredParty[]>>();
    for (const old of available.values()) {
      const k = key(old);
      if (k === null || skip?.has(k)) continue;
      const bucket = buckets.get(k) ?? new Map<string, StoredParty[]>();
      const group = bucket.get(old.signature);
      if (group) group.push(old);
      else bucket.set(old.signature, [old]);
      buckets.set(k, bucket);
    }
    remaining = remaining.filter((entry) => {
      const k = key(entry.r);
      const bucket = k === null ? undefined : buckets.get(k);
      if (!bucket?.size) return true;
      let best: StoredParty[] | undefined;
      let high = -1;
      for (const group of bucket.values()) {
        const candidate = group.at(-1)!;
        if (!compatibleEvidence(candidate, entry.r)) continue;
        const score = similarities(candidate, entry.r);
        if (score > high) {
          best = group;
          high = score;
        }
      }
      if (!best) return true;
      const old = best.pop()!;
      if (!best.length) bucket.delete(old.signature);
      entry.id = old.id;
      available.delete(old.id);
      return false;
    });
  };
  match((t) => "inputSignature" in t ? t.inputSignature : rowSignature({ ...t, merchant: "" }));
  // A new merchant code, balance or bank detail does not change the price we saw last time.
  match((t) => JSON.stringify([t.bookingDate, t.amountCents, t.counterparty, t.description, t.reference, t.counterpartyIban, t.payingCard]));
  match((t) => t.reference ? JSON.stringify([t.bookingDate, t.amountCents, t.reference, t.description]) : null);
  match((t) => t.counterpartyIban ? JSON.stringify([t.bookingDate, t.amountCents, t.counterpartyIban, t.description]) : null);
  match((t) => t.payingCard ? JSON.stringify([t.bookingDate, t.amountCents, t.payingCard, t.description]) : null);
  match((t) => JSON.stringify([t.bookingDate, t.amountCents, t.counterparty, t.description]));
  match((t) => t.description ? JSON.stringify([t.bookingDate, t.amountCents, t.description]) : null, true);
  // A corrected price sticks to its own unique reference or text before another purchase of the old price.
  match((t) => t.reference ? JSON.stringify([t.bookingDate, t.reference]) : null, true);
  match((t) => t.description ? JSON.stringify([t.bookingDate, t.counterparty, t.description]) : null, true);
  // A date and a price alone cannot identify a purchase when the bank reuses its ids.
  match((t) => t.counterparty ? JSON.stringify([t.bookingDate, t.amountCents, t.counterparty]) : null, true);
  if (!repeated) match((t) => JSON.stringify([t.bookingDate, t.counterparty, t.description, t.reference]));
  // An unmatched saved purchase may be on another day or missing from this answer. Never spend its id.
  let number = 0;
  for (const entry of remaining) {
    do {
      entry.id = stableId(prefix + number++);
    } while (saved.has(entry.id));
  }
}

/** Retrieve sparse occurrence numbers by their reference. An unchanged single booking needs no extra read. */
export async function retainBankIds(repo: FinanceRepo, accountId: string, entries: Entry[], existing: StoredParty[], pending: StoredParty[], source: string): Promise<void> {
  const known = new Map([...existing, ...pending].map((s) => [s.id, s]));
  const groups = new Map<string, Group>();
  let hasContent = false;
  for (const entry of entries) {
    const { r } = entry;
    if (r.externalId) entry.bankReferenceKey = bankReferenceKey(accountId, r.externalId);
    else hasContent = true;
    const base = r.externalId ? `x|${r.externalId}` : contentBase(r);
    const groupKey = r.status + (entry.bankReferenceKey ?? base);
    let group = groups.get(groupKey);
    if (!group) groups.set(groupKey, (group = { rows: [], saved: new Map(), prefix: `${accountId}|${r.status}|${base}|` }));
    group.rows.push(entry);
    // A restored row can predate the lookup key. Its existing occurrence number still counts.
    const old = known.get(entry.id);
    if (old) group.saved.set(old.id, old);
  }
  const include = (rows: StoredParty[], status: string) => {
    for (const old of rows) {
      if (old.bankReferenceKey) groups.get(status + old.bankReferenceKey)?.saved.set(old.id, old);
      else if (hasContent && old.source === source) groups.get(status + contentBase(old))?.saved.set(old.id, old);
    }
  };
  include(existing, "booked");
  include(pending, "pending");
  const outside: string[] = [];
  for (const g of groups.values()) {
    const first = g.rows[0]!;
    if (!first.bankReferenceKey || first.r.status !== "booked") continue;
    const old = g.saved.get(first.id);
    if (g.rows.length === 1 && old && old.signature === rowSignature({ ...first.r, merchant: old.merchant })) continue;
    outside.push(first.bankReferenceKey);
  }
  if (outside.length) {
    const extra = (await repo.bookedByReferences(accountId, outside)).filter((r) => !known.has(r.id));
    include(extra, "booked");
    for (const row of extra) existing.push(row);
  }
  for (const group of groups.values()) assign(group);
}
