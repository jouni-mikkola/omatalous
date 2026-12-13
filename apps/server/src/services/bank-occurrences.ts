import { fold, isCardEnvelopeOnly, type RawTransaction } from "@banking/core";
import { type FinanceRepo, rowSignature, type StoredParty } from "../db/finance-repo.ts";
import { stableId } from "../platform/ids.ts";

type Entry = { r: RawTransaction; id: string; bankOrdinal?: number; bankReferenceKey?: string };
type Group = { rows: Entry[]; saved: Map<string, StoredParty>; accountId: string };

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

type Message = { description: string | null; identityDescription?: string; alternateDescription?: string };
const previousText = (r: Message) => r.identityDescription ?? r.alternateDescription;

export function sameBankText(a: Message, b: Message): boolean {
  return !!a.description && !!b.description &&
    (a.description === b.description || previousText(a) === b.description || previousText(b) === a.description);
}

function scoreEntry(entry: Entry, old: StoredParty): number {
  const r = entry.r;
  if (!compatibleEvidence(old, r) || Math.sign(old.amountCents) !== Math.sign(r.amountCents)) return -1;
  const left = fold(old.counterparty ?? "").trim();
  const right = fold(r.counterparty ?? "").trim();
  // Generic card text and a price shared by different shops do not identify a payment.
  if (left && right && left !== right && !left.startsWith(right + " ") && !right.startsWith(left + " ")
    && left.split(/\s+/).sort().join(" ") !== right.split(/\s+/).sort().join(" ")
    && (!old.reference || old.reference !== r.reference)) return -1;
  return similarities(old, r) * 4 + Number(left === right) * 2 + Number(sameBankText(old, r));
}

/**
 * An old row may lack the card while another lacks the purchase day. Filling both columns can make
 * one incoming row fit either old one, but the other fit only one. Follow an alternating path to a
 * free place rather than duplicate the second row. Identical old rows share their capacity and rank.
 */
export function allocate<L, R>(
  rows: L[], groups: R[][], score: (left: L, right: R) => number, take: (left: L, right: R) => void, signature?: (entry: L) => string,
): void {
  if (!rows.length || !groups.length) return;
  type Pool = { rows: R[]; taken: Set<L> };
  type Choice = { pool: Pool; score: number };
  const pools = groups.map((group) => ({ rows: group, taken: new Set<L>() }));
  const choices = new Map<L, Choice[]>();
  const bySignature = new Map<string, Choice[]>();
  for (const entry of rows) {
    const key = signature?.(entry);
    let list = key === undefined ? undefined : bySignature.get(key);
    if (!list) {
      list = pools.flatMap((pool) => {
        const rank = score(entry, pool.rows[0]!);
        return rank < 0 ? [] : [{ pool, score: rank }];
      }).sort((a, b) => b.score - a.score);
      if (key !== undefined) bySignature.set(key, list);
    }
    if (list.length) choices.set(entry, list);
  }
  const assigned = new Map<L, Pool>();
  let room = pools.reduce((n, pool) => n + pool.rows.length, 0);
  const place = (first: L) => {
    const queue = [first];
    const via = new Map<Pool, L>();
    for (const entry of queue) {
      for (const { pool } of choices.get(entry)!) {
        if (via.has(pool)) continue;
        via.set(pool, entry);
        if (pool.taken.size === pool.rows.length) {
          for (const other of pool.taken) queue.push(other);
          continue;
        }
        let next: Pool | undefined = pool;
        while (next) {
          const moved: L = via.get(next)!;
          const previous = assigned.get(moved);
          previous?.taken.delete(moved);
          next.taken.add(moved);
          assigned.set(moved, next);
          next = previous;
        }
        room--;
        return;
      }
    }
  };
  const ordered = [...choices].sort(([, a], [, b]) => a.length - b.length || b[0]!.score - a[0]!.score);
  for (const [entry] of ordered) {
    if (!room) break;
    place(entry);
  }
  for (const [entry, pool] of assigned) take(entry, pool.rows.pop()!);
}

/**
 * Reserve full matches before settling changed rows, even when only one of a pair is returned.
 * Merchant is derived and can change on an upgrade. It is not part of the bank's evidence.
 */
export function assignBankIds({ rows, saved, accountId }: Group, reserved: Set<string>): void {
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
  const match = (key: Key, once = false, compare = scoreEntry) => {
    if (!remaining.length || !available.size) return;
    const skip = once ? new Set([...unique(key, saved.values()), ...unique(key, rows.map((e) => e.r))]) : null;
    const buckets = new Map<string, { pools: Map<string, StoredParty[]>; entries: Entry[] }>();
    for (const old of available.values()) {
      const k = key(old);
      if (k === null || skip?.has(k)) continue;
      const bucket = buckets.get(k) ?? { pools: new Map<string, StoredParty[]>(), entries: [] };
      const pool = bucket.pools.get(old.signature);
      if (pool) pool.push(old);
      else bucket.pools.set(old.signature, [old]);
      buckets.set(k, bucket);
    }
    for (const entry of remaining) {
      const k = key(entry.r);
      if (k !== null) buckets.get(k)?.entries.push(entry);
    }
    const matched = new Set<Entry>();
    for (const { entries, pools } of buckets.values()) {
      allocate(entries, [...pools.values()], compare, (entry, old) => {
        matched.add(entry);
        entry.id = old.id;
        available.delete(old.id);
      }, (entry) => JSON.stringify([rowSignature({ ...entry.r, merchant: "" }), previousText(entry.r)]));
    }
    remaining = remaining.filter((entry) => !matched.has(entry));
  };
  match((t) => "inputSignature" in t ? t.inputSignature : rowSignature({ ...t, merchant: "" }));
  if (remaining.some((entry) => previousText(entry.r))) {
    match((t) => "inputSignature" in t ? t.inputSignature : rowSignature({ ...t, description: previousText(t) ?? t.description, merchant: "" }));
  }
  // Within a price consider all compatible details in one pass. Committing a name first can
  // consume the only match of a row whose card was missing while another row lacked its name.
  match((t) => JSON.stringify([t.bookingDate, t.amountCents]), false, (entry, old) => {
    const { description, reference } = entry.r;
    // A single id at the same price and date can fill a bare card envelope in either field,
    // or correct the only name the bank supplied. A contradictory payment detail rules it out.
    if (!repeated && entry.r.externalId && compatibleEvidence(old, entry.r)
      && ((!description && !old.description) || isCardEnvelopeOnly(old.counterparty, old.description))) return 0;
    if (description && old.description && !sameBankText(old, entry.r) && (!reference || reference !== old.reference)) return -1;
    return scoreEntry(entry, old);
  });
  // A corrected price sticks to its own unique reference or text before another purchase of the old price.
  match((t) => t.reference ? JSON.stringify([t.bookingDate, Math.sign(t.amountCents), t.reference]) : null, true);
  match((t) => t.description ? JSON.stringify([t.bookingDate, Math.sign(t.amountCents), t.counterparty, t.description]) : null, true);
  // The earlier mapper printed a string as individual characters. The bank may correct
  // a price on the very fetch that fixes the text. Require the previous text to be unique too.
  if (remaining.some((entry) => previousText(entry.r))) {
    match((t) => {
      const text = previousText(t) ?? t.description;
      return text ? JSON.stringify([t.bookingDate, Math.sign(t.amountCents), t.counterparty, text]) : null;
    }, true);
  }
  match((t) => t.counterparty ? JSON.stringify([t.bookingDate, t.amountCents, t.counterparty]) : null, true);
  if (!repeated) match((t) => JSON.stringify([t.bookingDate, t.counterparty, t.description, t.reference]));
  // An unmatched saved purchase may be on another day or missing from this answer. Never spend its id.
  const next = new Map<string, number>();
  for (const entry of remaining) {
    const { r } = entry;
    const base = r.externalId ? `x|${r.externalId}` : contentBase(r);
    let number = next.get(base) ?? 0;
    do {
      entry.id = stableId(`${accountId}|${r.status}|${base}|${number++}`);
    } while (saved.has(entry.id) || reserved.has(entry.id));
    entry.bankOrdinal = number - 1;
    next.set(base, number);
  }
}

/** Retrieve sparse occurrence numbers by their reference. An unchanged single booking needs no extra read. */
export async function retainBankIds(repo: FinanceRepo, accountId: string, entries: Entry[], existing: StoredParty[], pending: StoredParty[], source: string, file: boolean, reserved: Set<string>): Promise<void> {
  const known = new Map([...existing, ...pending].map((s) => [s.id, s]));
  const groups = new Map<string, Group>();
  // File layouts have their own twin rules. A bank response can fill a field that was part of
  // a content-derived id: compare all the day's rows of that amount, then keep the original id.
  const contentGroup = (t: Input) => file ? contentBase(t) : `c|${t.bookingDate}|${t.amountCents}`;
  const claimed = new Set<string>();
  let hasContent = false;
  for (const entry of entries) {
    const { r } = entry;
    if (r.externalId) entry.bankReferenceKey = bankReferenceKey(accountId, r.externalId);
    else hasContent = true;
    const groupKey = r.status + (entry.bankReferenceKey ?? contentGroup(r));
    let group = groups.get(groupKey);
    if (!group) groups.set(groupKey, (group = { rows: [], saved: new Map(), accountId }));
    group.rows.push(entry);
    // A restored row can predate the lookup key. Its existing occurrence number still counts.
    const old = known.get(entry.id);
    if (old) {
      group.saved.set(old.id, old);
      claimed.add(old.id);
    }
  }
  const include = (rows: StoredParty[], status: string) => {
    for (const old of rows) {
      if (claimed.has(old.id)) continue;
      if (old.bankReferenceKey) groups.get(status + old.bankReferenceKey)?.saved.set(old.id, old);
      else if (hasContent && old.source === source) groups.get(status + contentGroup(old))?.saved.set(old.id, old);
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
  for (const group of groups.values()) assignBankIds(group, reserved);
}
