/** Reconcile a personal file with the signed-in member's stored payments, one stored id at most once. */
import type { RawTransaction } from "@banking/core";
import { bankSignature } from "../db/finance-repo.ts";
import type { OwnTransaction } from "../db/import-repo.ts";
import { stableId } from "../platform/ids.ts";
import { yieldToLoop } from "../platform/yield.ts";
import { assignBankIds, bankReferenceKey, compatibleEvidence, contentBase } from "./bank-occurrences.ts";
import type { Row } from "./data-import-session.ts";
import { bookingEvidence } from "./restored-payments.ts";
import { FILE_SOURCES } from "./ingest.ts";

type Incoming = { row: Row; account: string };
type Entry = { id: string; fid: string; r: RawTransaction };
type Proof = { key: string; origin: string; position: number; first: string };
type Series = { saved: Map<string, OwnTransaction>; rows: Entry[]; bankId: string | null };
type Scope = {
  byId: Map<string, OwnTransaction>;
  series: Map<string, Series>;
  transferred: Map<string, Series>;
  copies: number;
  originals: Map<string, Series>;
  candidates: Map<string, Map<string, Incoming[]>>;
  byContent: Map<string, Set<OwnTransaction>>;
  noReference: Map<string, Set<OwnTransaction>>;
};

const fields = (r: Row) => ({
  bookingDate: String(r.booking_date), valueDate: r.value_date as string | null, amountCents: Number(r.amount_cents),
  status: r.status as RawTransaction["status"], counterparty: r.counterparty as string | null, counterpartyIban: r.counterparty_iban as string | null,
  description: r.description as string | null, reference: r.reference as string | null, mcc: r.mcc as string | null,
  bankTxnCode: r.bank_txn_code as string | null, merchant: String(r.merchant), currency: String(r.currency),
  purchaseDate: r.purchase_date as string | null, balanceAfterCents: r.balance_after_cents as number | null,
  payingCard: r.paying_card as string | null, bankType: r.bank_type as string | null,
});

// A legacy file contains the local account and row id, without an origin field.
// Exclude content-derived payments, whose id involved no bank identifier.
function originOf(r: Row): string | null {
  if (FILE_SOURCES.has(String(r.source)) || r.source === "demo") return null;
  if (r.import_account_id) return String(r.import_account_id);
  if (!/^[0-9a-f]{24}$/.test(String(r.id))) return null;
  const content = [r.account_id, r.status, contentBase(fields(r)), 0].join("|");
  return stableId(content) === r.id ? null : String(r.account_id);
}

const paymentId = (origin: string, status: string, bankId: string, position: number) => stableId([origin, status, "x", bankId, position].join("|"));
const scopeKey = (account: string, status: string) => JSON.stringify([account, status]);
const originalKey = (origin: string, payment: string) => JSON.stringify([origin, payment]);

function include(scope: Scope, old: OwnTransaction): void {
  scope.byId.set(old.id, old);
  const signature = bankSignature(old);
  for (const index of old.bankId ? [scope.byContent] : [scope.byContent, scope.noReference]) {
    const copies = index.get(signature);
    if (copies) copies.add(old);
    else index.set(signature, new Set([old]));
  }
  const key = old.bankReferenceKey;
  if (!key) {
    // Until the first bank fetch there is no reference index. If a local id
    // collides, its original account can still tell us which rows to compare.
    if (old.origin && !FILE_SOURCES.has(old.source)) {
      const series = originalKey(old.origin, old.first);
      let group = scope.transferred.get(series);
      if (!group) scope.transferred.set(series, (group = { saved: new Map(), rows: [], bankId: null }));
      group.saved.set(old.id, old);
      scope.originals.set(originalKey(old.origin, old.original), group);
    }
    return;
  }
  let series = scope.series.get(key);
  if (!series) scope.series.set(key, (series = { saved: new Map(), rows: [], bankId: null }));
  series.saved.set(old.id, old);
  if (old.bankId && bankReferenceKey(old.accountId, old.bankId) === key) series.bankId = old.bankId;
  scope.originals.set(originalKey(old.origin ?? old.accountId, old.original), series);
  scope.originals.set(originalKey(old.origin ?? old.accountId, old.first), series);
}

/**
 * Reconstruct only a series from the original id. Position zero may belong to a
 * different purchase on the other installation. Leave the actual choice of row
 * to the same matching passes that a fresh bank answer goes through.
 */
async function matchSeries(scope: Scope, overlap: Map<string, string>, verified: Map<string, Proof>, used: Set<string>) {
  let work = 0;
  for (const [key, group] of scope.series) {
    const sample = group.saved.values().next().value!;
    const { bankId } = group;
    if (bankId) {
      for (const [origin, wanted] of scope.candidates) {
        let n = 0;
        while (wanted.size) {
          if (++work % 2000 === 0) await yieldToLoop();
          const original = paymentId(origin, sample.status, bankId, n);
          const found = wanted.get(original);
          if (!found && n >= group.saved.size) break;
          if (found) {
            for (const { row } of found) {
              const fid = String(row.id);
              const id = group.saved.has(fid) ? fid : paymentId(sample.accountId, sample.status, bankId, n);
              group.rows.push({ id, fid, r: { ...fields(row), externalId: bankId } });
              verified.set(fid, { key, origin, position: n, first: n ? paymentId(origin, sample.status, bankId, 0) : original });
            }
            wanted.delete(original);
          }
          n++;
        }
      }
    }
  }

  // An older transfer could identify each payment but not the series. A
  // newer file supplies the missing connection, even if it is in reverse
  // order. Join only groups tied by both the original account and local id.
  for (const [origin, wanted] of scope.candidates) {
    for (const [original, rows] of wanted) {
      const previousKey = originalKey(origin, original);
      const old = scope.transferred.get(previousKey);
      if (!old) continue;
      const first = rows.find(({ row }) => row.import_first_id)?.row.import_first_id;
      if (!first || first === original) continue;
      const nextKey = originalKey(origin, String(first));
      const next = scope.transferred.get(nextKey) ?? scope.originals.get(nextKey);
      scope.transferred.delete(previousKey);
      if (!next) {
        scope.transferred.set(nextKey, old);
        continue;
      }
      for (const [id, saved] of old.saved) {
        next.saved.set(id, saved);
        scope.originals.set(originalKey(origin, saved.original), next);
      }
    }
  }

  // Imported file twins can leave holes in the original numbering. A price
  // correction or a changed message need not have the same complete signature.
  // Limit probing by the earlier file rows and the same cues as a bank fetch.
  const possible = new Map<string, Set<Series>>();
  const sparse = [...scope.candidates.values()].some((wanted) => wanted.size && (scope.copies || [...wanted.values()].some((rows) => rows.some(({ row }) => row.import_ordinal))));
  if (sparse) for (const series of scope.series.values()) {
    if (!series.bankId) continue;
    for (const old of series.saved.values()) {
      for (const cue of bookingEvidence(old.bookingDate, old.amountCents, old.reference, old.description)) {
        const groups = possible.get(cue);
        if (groups) groups.add(series);
        else possible.set(cue, new Set([series]));
      }
    }
  }
  // An earlier transfer may have no raw response. Match its original id, or
  // check a sparse position against the reference of the known payment.
  for (const [origin, wanted] of scope.candidates) {
    for (const [original, rows] of wanted) {
      for (const { row } of rows) {
        const fid = String(row.id);
        const old = scope.byId.get(fid);
        const first = originalKey(origin, String(row.import_first_id ?? original));
        let group = scope.transferred.get(first) ?? scope.originals.get(first) ?? scope.originals.get(originalKey(origin, original))
          ?? (old?.bankReferenceKey ? scope.series.get(old.bankReferenceKey) : undefined);
        if (!group && (row.import_ordinal || scope.copies)) {
          const r = fields(row);
          const groups = new Set<Series>();
          for (const cue of bookingEvidence(r.bookingDate, r.amountCents, r.reference, r.description)) {
            for (const candidate of possible.get(cue) ?? []) groups.add(candidate);
          }
          for (const candidate of groups) {
            const start = Number(row.import_ordinal ?? 1);
            const end = row.import_ordinal ? start : scope.copies + candidate.saved.size;
            for (let n = start; n <= end; n++) {
              if (++work % 2000 === 0) await yieldToLoop();
              if (paymentId(origin, r.status, candidate.bankId!, n) !== original) continue;
              const key = candidate.saved.values().next().value!.bankReferenceKey!;
              verified.set(fid, { key, origin, position: n, first: n ? paymentId(origin, r.status, candidate.bankId!, 0) : original });
              group = candidate;
              break;
            }
            if (group) break;
          }
        }
        if (group) group.rows.push({ id: fid, fid, r: { ...fields(row), externalId: group.bankId } });
      }
    }
  }

  const reserved = new Set<string>();
  for (const { saved, rows } of [...scope.series.values(), ...scope.transferred.values()]) {
    if (!rows.length) continue;
    if (++work % 2000 === 0) await yieldToLoop();
    assignBankIds({ saved, rows, accountId: saved.values().next().value!.accountId }, reserved);
    for (const entry of rows) {
      if (!saved.has(entry.id)) continue;
      overlap.set(entry.fid, entry.id);
      used.add(entry.id);
    }
  }
}

/** Proved matches take precedence over a legacy file or an identical purchase with no bank evidence. */
export async function overlappingPayments(candidates: Incoming[], local: OwnTransaction[]) {
  const overlap = new Map<string, string>();
  const verified = new Map<string, Proof>();
  if (!local.length) return { overlap, verified };
  const scopes = new Map<string, Scope>();
  const used = new Set<string>();
  let work = 0;
  for (const old of local) {
    if (++work % 5000 === 0) await yieldToLoop();
    const key = scopeKey(old.accountId, old.status);
    let scope = scopes.get(key);
    if (!scope) scopes.set(key, (scope = { byId: new Map(), series: new Map(), copies: 0, transferred: new Map(), originals: new Map(), candidates: new Map(), byContent: new Map(), noReference: new Map() }));
    include(scope, old);
  }
  const pending = new Map<string, { row: Row; origin: string | null; scope: Scope }>();
  for (const incoming of candidates) {
    if (++work % 5000 === 0) await yieldToLoop();
    const { row, account } = incoming;
    const fid = String(row.id);
    const scope = scopes.get(scopeKey(account, String(row.status)));
    if (!scope || pending.has(fid)) continue;
    const origin = originOf(row);
    pending.set(fid, { row, origin, scope });
    if (!origin) {
      if (FILE_SOURCES.has(String(row.source))) scope.copies++;
      continue;
    }
    const payment = String(row.import_payment_id ?? fid);
    let wanted = scope.candidates.get(origin);
    if (!wanted) scope.candidates.set(origin, (wanted = new Map()));
    const copies = wanted.get(payment);
    if (copies) copies.push(incoming);
    else wanted.set(payment, [incoming]);
  }
  for (const scope of scopes.values()) await matchSeries(scope, overlap, verified, used);

  // Local ids of manual rows and earlier transfers survive edits to the data.
  for (const [fid, { scope }] of pending) {
    const old = scope.byId.get(fid);
    if (overlap.has(fid) || verified.has(fid) || !old || used.has(fid) || old.bankReferenceKey || old.origin) continue;
    overlap.set(fid, fid);
    used.add(fid);
  }
  for (const [fid, { row, origin, scope }] of pending) {
    if (overlap.has(fid)) continue;
    const input = fields(row);
    const options = (origin ? scope.noReference : scope.byContent).get(bankSignature(input));
    if (!options) continue;
    for (const old of options) {
      if (++work % 5000 === 0) await yieldToLoop();
      if (used.has(old.id)) {
        options.delete(old);
        continue;
      }
      if (!compatibleEvidence(old, input) || (origin && old.origin === origin)) continue;
      overlap.set(fid, old.id);
      used.add(old.id);
      break;
    }
  }
  return { overlap, verified };
}
