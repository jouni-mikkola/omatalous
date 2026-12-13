import type { RawTransaction } from "@banking/core";
import { type FinanceRepo, type RecoveredReference, rowSignature, type StoredParty } from "../db/finance-repo.ts";
import { stableId } from "../platform/ids.ts";
import { yieldToLoop } from "../platform/yield.ts";
import { bankReferenceKey } from "./bank-occurrences.ts";

type Old = Awaited<ReturnType<FinanceRepo["unindexedPayments"]>>["rows"][number];
type Series = { externalId: string; key: string; count: number; cues: Set<string> };
type Origin = { account: string; status: string; ids: Map<string, Old[]> };

// Only older exports lack a surviving hold's position. Never search an unbounded
// range of hashes on their behalf. New positions are tested directly, whatever their size.
const LEGACY_HOLD_POSITIONS = 128;

const holdReference = (amount: number, ref: string) => "hold|" + Math.sign(amount) + "|" + ref;

// A sparse match needs the same amount, a reference or a text supporting a corrected
// price on the same day. These only bound the search. An id must still match in full.
export function bookingEvidence(day: string, amount: number, ref: string | null, text: string | null, previous?: string): string[] {
  const keys = [day + "|amount|" + amount];
  if (ref) keys.push(day + "|ref|" + ref);
  // A correction may also supply or drop the reference, or update the message format.
  if (text || !ref) keys.push(day + "|text|" + (text ?? ""));
  if (previous && previous !== text) keys.push(day + "|text|" + previous);
  return keys;
}

/**
 * An export has the payment id but no raw bank data. Verify the id by applying the same
 * numbering to the bank's next answer. The first occurrence can be outside the overlap,
 * and the account or payment can have a new local id by the time the bank is linked.
 * Only the derived lookup changes. The id the member's notes and splits refer to stays.
 */
export async function recoverImportedPayments(repo: FinanceRepo, accountId: string, source: string, raws: readonly RawTransaction[]) {
  const reserved = new Set<string>();
  const legacy = new Set<string>();
  if (!raws.some((r) => r.externalId)) return { reserved, legacy };
  const { rows: previous, skipped } = await repo.unindexedPayments(accountId, source);
  if (!previous.length) return { reserved, legacy };
  const origins = new Map<string, Origin>();
  for (const row of previous) {
    const account = row.origin ?? row.hint ?? accountId;
    const tag = JSON.stringify([row.status, account]);
    let origin = origins.get(tag);
    if (!origin) origins.set(tag, (origin = { account, status: row.status, ids: new Map() }));
    // Two files may each carry a different first purchase of a reused reference.
    // Once the bank verifies the series, include all rows that had this original id.
    const copies = origin.ids.get(row.original);
    if (copies) copies.push(row);
    else origin.ids.set(row.original, [row]);
    reserved.add(row.id);
    if (!row.origin) legacy.add(row.id);
  }
  const series = new Map<string, Series>();
  for (const r of raws) {
    if (!r.externalId) continue;
    let entry = series.get(r.externalId);
    if (!entry) series.set(r.externalId, (entry = { externalId: r.externalId, key: bankReferenceKey(accountId, r.externalId), count: 0, cues: new Set() }));
    entry.count++;
    if (r.reference) entry.cues.add(holdReference(r.amountCents, r.reference));
    for (const cue of bookingEvidence(r.bookingDate, r.amountCents, r.reference, r.description, r.identityDescription ?? r.alternateDescription)) entry.cues.add(cue);
  }
  const keys = new Map<string, RecoveredReference>();
  let work = 0;
  for (const origin of origins.values()) {
    // The booked response can be the first evidence of a restored hold. Test its
    // pending id too, so a change of price can still carry the member's choices.
    const unmatched = new Map<string, number>();
    for (const copies of origin.ids.values()) for (const old of copies) {
      for (const cue of bookingEvidence(old.day, old.amount, old.reference, old.description)) unmatched.set(cue, (unmatched.get(cue) ?? 0) + 1);
    }
    const step = (entry: Series, ordinal: number) => {
      const original = stableId(`${origin.account}|${origin.status}|x|${entry.externalId}|${ordinal}`);
      const copies = origin.ids.get(original);
      if (!copies) return false;
      origin.ids.delete(original);
      // A later export can be compared before another fetch, even if the original file lacked the series.
      const first = ordinal ? stableId(`${origin.account}|${origin.status}|x|${entry.externalId}|0`) : original;
      for (const row of copies) {
        keys.set(row.id, { key: entry.key, first, position: ordinal });
        for (const cue of bookingEvidence(row.day, row.amount, row.reference, row.description)) {
          const left = unmatched.get(cue)! - 1;
          if (left) unmatched.set(cue, left);
          else unmatched.delete(cue);
        }
      }
      return true;
    };
    const holes = new Map<Series, number>();
    for (const entry of series.values()) {
      if (!origin.ids.size) break;
      // Try the positions of this answer and every contiguous occurrence beyond it first.
      let ordinal = 0;
      while (origin.ids.size) {
        if (++work % 2000 === 0) await yieldToLoop();
        if (!step(entry, ordinal++) && ordinal >= entry.count) break;
      }
      holes.set(entry, ordinal);
    }
    if (!origin.ids.size) continue;
    // A gap can also be the position of a hold that disappeared before the export.
    // The booking may be on another day and for another amount. Its reference only
    // selects positions to try, never a row to update without a full id match.
    const positions = new Map<string, Set<number>>();
    const legacyHolds = new Set<string>();
    for (const copies of origin.ids.values()) for (const row of copies) {
      const cues = bookingEvidence(row.day, row.amount, row.reference, row.description);
      if (origin.status === "pending" && row.reference) {
        const ref = holdReference(row.amount, row.reference);
        cues.push(ref);
        if (row.ordinal === null) legacyHolds.add(ref);
      }
      if (!row.ordinal) continue;
      for (const cue of cues) {
        let numbers = positions.get(cue);
        if (!numbers) positions.set(cue, (numbers = new Set()));
        numbers.add(row.ordinal);
      }
    }
    for (const [entry, start] of holes) {
      if (!origin.ids.size) break;
      const candidates = new Set<number>();
      for (const cue of entry.cues) {
        for (const n of positions.get(cue) ?? []) if (n >= start) candidates.add(n);
        if (legacyHolds.has(cue)) for (let i = start; i < LEGACY_HOLD_POSITIONS; i++) candidates.add(i);
      }
      for (const n of candidates) {
        if (++work % 2000 === 0) await yieldToLoop();
        step(entry, n);
      }
    }
    if (origin.status === "pending") continue;
    // A previous narrow fetch may already have indexed individual occurrences between
    // file twins. Those numbers still belong to this series and are not missing positions.
    if (!origin.ids.size) continue;
    const relevant = [...holes].filter(([entry]) => [...entry.cues].some((c) => unmatched.has(c)));
    if (!relevant.length) continue;
    const indexed = new Map<string, number>();
    for (const old of await repo.bookedByReferences(accountId, relevant.map(([entry]) => entry.key))) {
      if (old.bankReferenceKey) indexed.set(old.bankReferenceKey, (indexed.get(old.bankReferenceKey) ?? 0) + 1);
    }
    for (const [entry, start] of relevant) {
      if (!origin.ids.size) break;
      if (![...entry.cues].some((c) => unmatched.has(c))) continue;
      let misses = skipped + (indexed.get(entry.key) ?? 0);
      let ordinal = start;
      // Finish the series even when its first match was the only day in the narrow answer.
      while (misses && origin.ids.size) {
        if (++work % 2000 === 0) await yieldToLoop();
        if (!step(entry, ordinal++)) misses--;
      }
    }
  }
  if (keys.size) {
    await repo.recoverReferences(accountId, source, keys);
    for (const id of keys.keys()) {
      reserved.delete(id);
      legacy.delete(id);
    }
  }
  return { reserved, legacy };
}

/**
 * An import by an older build can lack the
 * account id originally used to number the payments. Apply the importer's own rule
 * in reverse: one stored copy per matching answer. Keep distinct native ids first.
 * Compare the exported bank fields including card and purchase date. The merchant
 * is derived, and the business id is absent from the file.
 */
export async function matchRestoredCopies(
  repo: FinanceRepo, accountId: string, source: string,
  entries: { r: RawTransaction; id: string; bankReferenceKey?: string }[],
  existing: StoredParty[], pending: StoredParty[], legacy: Set<string>,
): Promise<void> {
  const claimed = new Set(entries.map((e) => e.id));
  const held = new Set<string>();
  const pool = new Map<string, StoredParty[]>();
  const signature = (row: Omit<Parameters<typeof rowSignature>[0], "merchant">) => rowSignature({ ...row, merchant: "", counterpartyBusinessId: null });
  const include = (rows: StoredParty[], status: string) => {
    for (const row of rows) {
      held.add(row.id);
      if (claimed.has(row.id) || !legacy.has(row.id) || row.bankReferenceKey || row.source !== source) continue;
      const key = signature({ ...row, status });
      const copies = pool.get(key);
      if (copies) copies.push(row);
      else pool.set(key, [row]);
    }
  };
  include(existing, "booked");
  include(pending, "pending");
  const keys = new Map<string, RecoveredReference>();
  for (const entry of entries) {
    if (!entry.bankReferenceKey || held.has(entry.id)) continue;
    const r = entry.r;
    const previous = r.identityDescription ?? r.alternateDescription;
    const copy = pool.get(signature(r))?.pop() ?? (previous ? pool.get(signature({ ...r, description: previous }))?.pop() : undefined);
    if (!copy) continue;
    entry.id = copy.id;
    copy.bankReferenceKey = entry.bankReferenceKey;
    keys.set(copy.id, { key: entry.bankReferenceKey, first: null, position: null });
  }
  if (keys.size) await repo.recoverReferences(accountId, source, keys);
}
