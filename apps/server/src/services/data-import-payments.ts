/** Reconcile a personal file with the signed-in member's stored payments, one stored id at most once. */
import { bankSignature } from "../db/finance-repo.ts";
import type { OwnTransaction } from "../db/import-repo.ts";
import { stableId } from "../platform/ids.ts";
import { yieldToLoop } from "../platform/yield.ts";
import { bankReferenceKey, contentBase } from "./bank-occurrences.ts";
import type { Row } from "./data-import-session.ts";
import { FILE_SOURCES } from "./ingest.ts";

type Incoming = { row: Row; account: string };
type Bucket = {
  rows: OwnTransaction[];
  unknown: OwnTransaction[];
  transferred?: Map<string, OwnTransaction[]>;
  requests?: Map<string, Map<string, string>>;
};

const fields = (r: Row) => ({
  bookingDate: String(r.booking_date), valueDate: r.value_date as string | null, amountCents: Number(r.amount_cents),
  status: String(r.status), counterparty: r.counterparty as string | null, counterpartyIban: r.counterparty_iban as string | null,
  description: r.description as string | null, reference: r.reference as string | null, mcc: r.mcc as string | null,
  bankTxnCode: r.bank_txn_code as string | null, merchant: String(r.merchant),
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

const originKey = (account: string, origin: string, payment: string) => JSON.stringify([account, origin, payment]);

const paymentId = (origin: string, old: OwnTransaction, position: number) => stableId([origin, old.status, "x", old.bankId, position].join("|"));

/** Recover positions for histories from before the ordinal column. A shared
 * reference can span several days, signatures and even earlier file twins. */
async function positions(local: OwnTransaction[]) {
  const groups = new Map<string, Map<string, OwnTransaction>>();
  const result = new Map<string, number>();
  for (const old of local) {
    if (!old.origin || !old.bankId || old.ordinal !== null || paymentId(old.origin, old, 0) === old.original) continue;
    const key = JSON.stringify([old.origin, old.status, old.bankKey]);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = new Map()));
    group.set(old.original, old);
  }
  let work = 0;
  for (const group of groups.values()) {
    const sample = group.values().next().value!;
    let gaps = 0;
    for (let n = 1; group.size && gaps < 128; n++) {
      if (++work % 5000 === 0) await yieldToLoop();
      const id = paymentId(sample.origin!, sample, n);
      const old = group.get(id);
      if (old) {
        result.set(old.id, n);
        group.delete(id);
      } else gaps++;
    }
  }
  return result;
}

/**
 * Do not give a different payment's id to an identical purchase. Reserve proved matches
 * first, even when an older file row occurs earlier. The bank's private identifier, if
 * available here, is used only to reconstruct a local id and never enters a file or plan.
 */
export async function overlappingPayments(candidates: Incoming[], local: OwnTransaction[], exists: (id: string) => boolean): Promise<Map<string, string>> {
  const overlap = new Map<string, string>();
  if (!local.length) return overlap;
  const originals = new Map<string, OwnTransaction>();
  const pool = new Map<string, Bucket>();
  const used = new Set<string>();
  const claim = (id: string, old: OwnTransaction) => {
    used.add(old.id);
    overlap.set(id, old.id);
  };
  let work = 0;
  for (const old of local) {
    if (++work % 5000 === 0) await yieldToLoop();
    if (exists(old.id)) continue;
    if (old.origin) originals.set(originKey(old.accountId, old.origin, old.original), old);
    const key = JSON.stringify([old.accountId, bankSignature(old)]);
    let bucket = pool.get(key);
    if (!bucket) pool.set(key, (bucket = { rows: [], unknown: [] }));
    bucket.rows.push(old);
    if (!old.origin) bucket.unknown.push(old);
    else if (!old.bankId) {
      bucket.transferred ??= new Map();
      let rows = bucket.transferred.get(old.origin);
      if (!rows) bucket.transferred.set(old.origin, (rows = []));
      rows.push(old);
    }
  }

  const pending = new Map<string, { origin: string | null; bucket: Bucket }>();
  for (const { row, account } of candidates) {
    if (++work % 5000 === 0) await yieldToLoop();
    const id = String(row.id);
    if (exists(id) || overlap.has(id) || pending.has(id)) continue;
    const origin = originOf(row);
    const old = origin && originals.get(originKey(account, origin, String(row.import_payment_id ?? id)));
    if (old && !used.has(old.id)) {
      claim(id, old);
      continue;
    }
    const bucket = pool.get(JSON.stringify([account, bankSignature(fields(row))]));
    if (!bucket) continue;
    pending.set(id, { origin, bucket });
    if (origin) {
      bucket.requests ??= new Map();
      let wanted = bucket.requests.get(origin);
      if (!wanted) bucket.requests.set(origin, (wanted = new Map()));
      wanted.set(String(row.import_payment_id ?? id), id);
    }
  }

  const prior = await positions(local);
  // One pass over matching rows per original account. Rebuilding the id with
  // the original position keeps even identical occurrences in order.
  for (const bucket of pool.values()) {
    if (!bucket.requests) continue;
    for (const [origin, wanted] of bucket.requests) {
      for (const old of bucket.rows) {
        if (++work % 5000 === 0) await yieldToLoop();
        if (used.has(old.id) || !old.origin || old.origin === origin || !old.bankId) continue;
        if (old.bankKey !== bankReferenceKey(old.accountId, old.bankId)) continue;
        const id = wanted.get(paymentId(origin, old, old.ordinal ?? prior.get(old.id) ?? 0));
        if (id && !overlap.has(id)) claim(id, old);
      }
    }
  }

  // With no bank identity on one side, retain the established one-to-one
  // content match for legacy files, manual imports and file twins.
  for (const [id, { origin, bucket }] of pending) {
    if (overlap.has(id)) continue;
    const options = origin ? bucket.unknown : bucket.rows;
    while (options.length && used.has(options.at(-1)!.id)) options.pop();
    let old = options.pop();
    // Two personal files can have different local account ids and no raw response
    // left on either side. An id from the same origin is still decisive.
    if (!old && origin && bucket.transferred) {
      for (const [seed, rows] of bucket.transferred) {
        if (seed === origin) continue;
        while (rows.length && used.has(rows.at(-1)!.id)) rows.pop();
        old = rows.pop();
        if (!rows.length) bucket.transferred.delete(seed);
        if (old) break;
      }
    }
    if (old) claim(id, old);
  }
  return overlap;
}
