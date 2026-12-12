import { daysBetween, fillEnvelopeMerchants, fold, mergeMerchantVariants, normalizeMerchant, type RawTransaction, UNKNOWN_MERCHANT } from "@banking/core";
import { type FinanceRepo, rowSignature, type StoredParty, WRITE_CHUNK } from "../db/finance-repo.ts";
import type { StoredTransaction } from "../db/rows.ts";
import { yieldToLoop } from "../platform/yield.ts";
import { compatibleEvidence, contentBase, retainBankIds, similarities } from "./bank-occurrences.ts";
import { stableId } from "../platform/ids.ts";

export interface IngestResult {
  fetched: number;
  inserted: number;
  updated: number;
  /** Already stored: given by another source (a CSV covering the same days) or by an earlier import of the same kind in another layout. */
  skipped: number;
  /** Pending rows of the answer that a booked row of the same answer replaced: the booked row is the payment. */
  replaced: number;
  /** Pending rows kept as the answer gave them. Every fetched row is `inserted`, `updated`, `skipped`, `replaced` or `pending`. */
  pending: number;
  /**
   * Rows written or removed. Zero when the rows were all stored already with the same bank fields: nothing was
   * written then, and there is nothing to process again.
   */
  changed: number;
}

/** How many days after a pending row's date its booked row may be dated. */
const BOOKING_DELAY_DAYS = 7;

interface Party {
  merchant: string;
  counterparty: string | null;
  description: string | null;
  /** Where the row came from: a file's message is told from a bank's description by this. */
  source?: string;
}

/** Sources whose description is a message read from a file the user imported, not text the bank gave. */
const FILE_SOURCES: ReadonlySet<string> = new Set(["csv", "cardfile", "bankfile"]);

/**
 * Whether two rows with the same day and amount can be one payment that reached us twice, as a bank row and a
 * CSV row or as a pending row and its booked row. The texts differ between sources, so the merchant names only
 * have to agree on their first word, or one row's text has to name the other's merchant. A row without a
 * merchant says nothing and agrees with any. Two different shops that charged the same amount on the same day
 * disagree, and both are kept. The description of a bank's row can name its merchant. The message of a file row
 * (FILE_SOURCES) cannot: a file row is a twin of the same counterparty's row alone, and never of a row its message
 * names or whose message names it, whichever of the two was stored first.
 */
function sameParty(a: Party, b: Party): boolean {
  if (a.merchant === UNKNOWN_MERCHANT || b.merchant === UNKNOWN_MERCHANT) return true;
  const ma = fold(a.merchant).trim();
  const mb = fold(b.merchant).trim();
  if (ma === mb) return true;
  const first = (m: string) => m.split(/\s+/)[0] ?? "";
  if (first(ma).length >= 3 && first(ma) === first(mb)) return true;
  const text = (p: Party) => fold([p.counterparty, p.source && FILE_SOURCES.has(p.source) ? null : p.description].filter(Boolean).join(" "));
  return (mb.length >= 4 && text(a).includes(mb)) || (ma.length >= 4 && text(b).includes(ma));
}

/** The candidate that names the same merchant exactly, else the first. */
function closest<T extends Party>(candidates: readonly T[], party: Party): T | undefined {
  return candidates.find((c) => fold(c.merchant) === fold(party.merchant)) ?? candidates[0];
}

type Entry = { r: RawTransaction; id: string; party: Party; bankReferenceKey?: string; storedBooking?: boolean };
type Hold = Awaited<ReturnType<FinanceRepo["pendingRows"]>>[number];

/** Resolve each side at most once, strongest evidence first. Retain one proposal per hold, not every possible pair. */
function pairByAmount<T>(left: readonly T[], amount: (p: T) => number, right: Entry[], score: (p: T, e: Entry) => number, take: (p: T, e: Entry) => void): void {
  if (!left.length || !right.length) return;
  const buckets = new Map<number, Set<Entry>>();
  for (const e of right) {
    const cents = e.r.amountCents;
    const bucket = buckets.get(cents);
    if (bucket) bucket.add(e);
    else buckets.set(cents, new Set([e]));
  }
  const proposals = new Map<number, { p: T; e: Entry }[]>();
  const propose = (p: T, previous?: number) => {
    let high = -1;
    let choice: Entry | undefined;
    for (const e of buckets.get(amount(p)) ?? []) {
      const match = score(p, e);
      if (match === previous) {
        buckets.get(amount(p))!.delete(e);
        take(p, e);
        return;
      }
      if (match > high) {
        high = match;
        choice = e;
      }
    }
    if (!choice) return;
    const group = proposals.get(high) ?? [];
    group.push({ p, e: choice });
    proposals.set(high, group);
  };
  for (const p of left) propose(p);
  while (proposals.size) {
    const high = Math.max(...proposals.keys());
    const batch = proposals.get(high)!;
    proposals.delete(high);
    for (const { p, e } of batch) {
      if (buckets.get(amount(p))!.delete(e)) take(p, e);
      else propose(p, high);
    }
  }
}

function evidence(p: StoredParty | RawTransaction, key: string | null | undefined, e: Entry): number {
  return ((key && key === e.bankReferenceKey ? 2 : 0) + Number(!!p.description && p.description === e.r.description)) * 1024 + similarities(p, e.r);
}

type Payment = Hold | Entry;
const details = (p: Payment) => "r" in p ? p.r : p;
const strongKey = (p: Payment) => {
  const { reference, amountCents } = details(p);
  return p.bankReferenceKey && reference ? JSON.stringify([p.bankReferenceKey, reference, Math.sign(amountCents)]) : null;
};

/** A final debit can differ from its hold. A unique bank id AND payment reference can tie them even then. */
function pairPayments<T extends Payment>(left: T[], right: Entry[], score: (p: T, e: Entry) => number, take: (p: T, e: Entry) => void): void {
  if (!left.length || !right.length) return;
  const single = <U extends Payment>(payments: U[]) => {
    const byKey = new Map<string, U | null>();
    for (const payment of payments) {
      const key = strongKey(payment);
      if (key) byKey.set(key, byKey.has(key) ? null : payment);
    }
    return byKey;
  };
  const targets = single(right);
  const taken = new Set<Payment>();
  for (const [key, p] of single(left)) {
    const e = targets.get(key);
    if (!p || !e || score(p, e) < 0) continue;
    take(p, e);
    taken.add(p);
    taken.add(e);
  }
  pairByAmount(left.filter((p) => !taken.has(p)), (p) => details(p).amountCents, right.filter((e) => !taken.has(e) && !e.storedBooking), score, take);
}

/**
 * Settle old holds against all new evidence at once. A pending row still in the answer reserves its
 * own annotation even when a new purchase of the same price was listed first. Then collapse a hold
 * the bank also lists as booked, unless that would join two distinct earlier purchases.
 */
function settleHolds(stored: Hold[], incoming: Entry[], existing: Set<string>) {
  const owners = new Map<string, Hold>();
  const dropped = new Set<string>();
  const pending = incoming.filter((e) => e.r.status === "pending");
  const bookings = incoming.filter((e) => e.r.status === "booked");
  const current = new Map(pending.map((p) => [p.id, p]));
  const free = stored.filter((p) => {
    const e = current.get(p.id);
    if (!e || !compatibleEvidence(p, e.r)) return true;
    owners.set(e.id, p);
    return false;
  });
  const targets = incoming.filter((e) => !owners.has(e.id));
  // A backfill can already have stored the booking. Only explicit, unique references may claim it.
  pairPayments(free, targets.map((e) => existing.has(e.id) ? { ...e, storedBooking: true } : e), (p, e) => {
    const gap = daysBetween(p.bookingDate, e.r.bookingDate);
    if ((gap < 0 && e.r.status === "booked") || Math.abs(gap) > BOOKING_DELAY_DAYS || !compatibleEvidence(p, e.r) || !sameParty(p, e.party)) return -1;
    const score = evidence(p, p.bankReferenceKey, e) + Number(fold(p.merchant) === fold(e.party.merchant));
    return (score * 2 + Number(e.r.status === "pending")) * (BOOKING_DELAY_DAYS + 1) - Math.abs(gap) + BOOKING_DELAY_DAYS;
  }, (p, e) => owners.set(e.id, p));

  pairPayments(pending, bookings, (p, e) => {
    const days = daysBetween(p.r.bookingDate, e.r.bookingDate);
    if (days < 0 || days > BOOKING_DELAY_DAYS || !compatibleEvidence(p.r, e.r) || !sameParty(p.party, e.party)) return -1;
    if (owners.has(p.id) && (owners.has(e.id) || (existing.has(e.id) && (!strongKey(p) || strongKey(p) !== strongKey(e))))) return -1;
    // If both are still listed, conflicting descriptions are evidence of two separate purchases.
    if (p.r.description && e.r.description && p.r.description !== e.r.description && (!p.r.reference || p.r.reference !== e.r.reference)) return -1;
    const score = evidence(p.r, p.bankReferenceKey, e);
    return score * (BOOKING_DELAY_DAYS + 1) + BOOKING_DELAY_DAYS - days;
  }, (p, e) => {
    dropped.add(p.id);
    const old = owners.get(p.id);
    if (old) {
      owners.delete(p.id);
      owners.set(e.id, old);
    }
  });
  return { owners, dropped };
}

/**
 * Stores transactions for one account. Ids are derived from the bank's own
 * id when there is one, otherwise from the transaction content plus an
 * occurrence counter (two identical coffees on the same day stay two rows).
 *
 * Pending transactions are replaced wholesale on every sync because banks
 * give them a new identity once they are booked. A booked row also replaces
 * the pending row it matches, one listed in the same answer or one stored,
 * and takes the user's category from it. A backfill of older days (`keepPending`) leaves the stored pending rows as
 * they are: its answer holds none, and would otherwise be taken for a sync in which they were all booked.
 */
export async function ingestTransactions(repo: FinanceRepo, accountId: string, raws: readonly RawTransaction[], source: string, opts: { keepPending?: boolean } = {}): Promise<IngestResult> {
  const booked = raws.filter((r) => r.status === "booked");
  const pending = raws.filter((r) => r.status === "pending");
  const result: IngestResult = { fetched: raws.length, inserted: 0, updated: 0, skipped: 0, replaced: 0, pending: 0, changed: 0 };

  const dates = booked.map((r) => r.bookingDate).sort();
  const existing = dates.length ? await repo.transactionKeys(accountId, dates[0]!, dates[dates.length - 1]!) : [];
  // ids first: the occurrence counter numbers identical rows in the order they came
  const seenBase = new Map<string, number>();
  const entries: Entry[] = [];
  for (const r of [...booked, ...pending]) {
    // a first sync or a big CSV is tens of thousands of rows: give the event loop back now and then
    if (entries.length % 2000 === 1999) await yieldToLoop();
    const base = r.externalId
      ? `x|${r.externalId}`
      : contentBase(r);
    const counter = r.status + base;
    const occurrence = seenBase.get(counter) ?? 0;
    seenBase.set(counter, occurrence + 1);
    const id = stableId(`${accountId}|${r.status}|${base}|${occurrence}`);
    entries.push({ r, id, party: { merchant: normalizeMerchant(r.counterparty, r.description), counterparty: r.counterparty, description: r.description, source } });
  }

  const stored = await repo.pendingRows(accountId);
  await retainBankIds(repo, accountId, entries, existing, stored, source);
  const existingSignature = new Map(existing.map((e) => [e.id, e.signature]));
  const existingIds = new Set(existingSignature.keys());

  // a row of only a card's currency, country and city takes the merchant of the same card's row of the same sum
  const filled = fillEnvelopeMerchants([
    ...existing.map((e) => ({ ...e, accountId })),
    ...entries.map((e) => ({ id: e.id, accountId, bookingDate: e.r.bookingDate, amountCents: e.r.amountCents, counterparty: e.r.counterparty, description: e.r.description, merchant: e.party.merchant })),
  ]);
  for (const e of entries) e.party.merchant = filled.get(e.id) ?? e.party.merchant;
  // a name that is the same merchant written differently (cut, reordered) takes the fuller name of the rows stored or imported
  const entryIds = new Set(entries.map((e) => e.id));
  const variants = mergeMerchantVariants([...existing.filter((e) => !entryIds.has(e.id)).map((e) => ({ id: e.id, merchant: e.merchant })), ...entries.map((e) => ({ id: e.id, merchant: e.party.merchant }))], await repo.merchantCounts());
  for (const e of entries) e.party.merchant = variants.get(e.id) ?? e.party.merchant;

  // Rows stored for the same day and amount that this import does not name: a new row is a duplicate only if it is one
  // of them. Another source's rows qualify. So do rows of the same source from an earlier import, which the same
  // purchase reaches under another id when the file has another layout. A row with the bank's own id is never a twin of
  // a same-source row, because two ids are two payments.
  const importIds = new Set(entries.map((e) => e.id));
  const others = new Map<string, StoredParty[]>();
  const earlier = new Map<string, StoredParty[]>();
  for (const e of existing) {
    if (e.source === source && importIds.has(e.id)) continue;
    const key = `${e.bookingDate}|${e.amountCents}`;
    const into = e.source === source ? earlier : others;
    const group = into.get(key);
    if (group) group.push(e);
    else into.set(key, [e]);
  }
  const usedOthers = new Set<string>();

  // Establish which rows are actually being stored before assigning a hold to any of them.
  const incoming: Entry[] = [];
  for (const e of entries) {
    if (e.r.status === "booked") {
      if (existingIds.has(e.id)) result.updated++;
      else {
        const key = `${e.r.bookingDate}|${e.r.amountCents}`;
        const candidates = [...(others.get(key) ?? []), ...(e.r.externalId ? [] : (earlier.get(key) ?? []))];
        const twin = closest(candidates.filter((o) => !usedOthers.has(o.id) && compatibleEvidence(o, e.r) && sameParty(o, e.party)), e.party);
        if (twin) {
          usedOthers.add(twin.id);
          result.skipped++;
          continue;
        }
        result.inserted++;
      }
    }
    incoming.push(e);
  }

  const { owners, dropped } = opts.keepPending || (!stored.length && !pending.length)
    ? { owners: new Map<string, Hold>(), dropped: new Set<string>() }
    : settleHolds(stored, incoming, existingIds);
  const rows: Omit<StoredTransaction, "userId">[] = [];
  for (const [i, entry] of incoming.entries()) {
    if (i % 2000 === 1999) await yieldToLoop();
    const { r, id, party } = entry;
    if (dropped.has(id)) {
      result.replaced++;
      continue;
    }
    if (r.status === "pending") result.pending++;
    const old = owners.get(id);
    const userCategory = old?.categorySource === "user" ? old.category : null;

    const row: Omit<StoredTransaction, "userId"> = {
      id,
      accountId,
      bankReferenceKey: entry.bankReferenceKey,
      bookingDate: r.bookingDate,
      valueDate: r.valueDate,
      amountCents: r.amountCents,
      currency: r.currency,
      status: r.status,
      counterparty: r.counterparty,
      counterpartyIban: r.counterpartyIban,
      description: r.description,
      reference: r.reference,
      mcc: r.mcc,
      bankTxnCode: r.bankTxnCode ?? null,
      merchant: party.merchant,
      // placeholders (enrichment runs right after ingestion), unless the user had chosen
      category: userCategory ?? (r.amountCents >= 0 ? "income" : "other"),
      categorySource: userCategory ? "user" : "default",
      isTransfer: false,
      source,
      purchaseDate: r.purchaseDate ?? null,
      balanceAfterCents: r.balanceAfterCents ?? null,
      bankType: r.bankType ?? null,
      payingCard: r.payingCard ?? null,
      counterpartyBusinessId: r.counterpartyBusinessId ?? null,
      raw: r.raw === undefined ? null : JSON.stringify(r.raw),
    };
    // a row stored already with the same bank fields is not written again (a sync re-reads ten days)
    if (r.status === "booked" && existingSignature.get(id) === rowSignature(row)) continue;
    rows.push(row);
  }

  // the pending rows of a sync replace the stored ones; when they are the same rows, nothing is replaced
  const bookedRows = rows.filter((r) => r.status === "booked");
  const pendingRows = opts.keepPending ? [] : rows.filter((r) => r.status === "pending");
  const storedPending = new Map(stored.map((p) => [p.id, p.signature]));
  const pendingChanged = !opts.keepPending && (pendingRows.length !== storedPending.size || pendingRows.some((r) => storedPending.get(r.id) !== rowSignature(r)));
  const writes = [...bookedRows, ...(pendingChanged ? pendingRows : [])];
  result.changed = writes.length + (pendingChanged ? storedPending.size : 0);
  if (!pendingChanged && !writes.length) return result;

  const at = new Date().toISOString();
  const carries = pendingChanged ? [...owners].flatMap(([id, p]) =>
    existingIds.has(id) && (p.note || p.categorySource === "user") ? repo.carryHoldStatements(p.id, id) : [],
  ) : [];
  const statements = [...carries, ...(pendingChanged ? [repo.deletePendingStatement(accountId)] : []), ...repo.upsertStatements(writes, at)];
  // the delete above takes the notes of the pending rows with it: a note on a row that is replaced, or sent again, is
  // written on the row that takes over, after the rows are stored
  for (const row of writes) {
    const carried = owners.get(row.id);
    if (!existingIds.has(row.id) && carried?.note && carried.notedAt) statements.push(repo.putNoteStatement(row.id, carried.note, carried.notedAt));
  }
  // reprocess runs next; if the process dies first the mark brings it back (services/enrich.ts, hourly tick)
  if (statements.length <= WRITE_CHUNK) {
    await repo.batch([...statements, ...repo.unprocessedStatements(at)]);
    return result;
  }
  // A big import goes in transactions of a couple of thousand rows with the event loop given back in between. The
  // mark is in the first one, so a stop halfway leaves it set, and in the last one again, because a reprocess that ran
  // in between clears the mark it saw. Ids are derived from the rows, so a repeated import fills in what is missing.
  for (let i = 0; i < statements.length; i += WRITE_CHUNK) {
    const chunk = statements.slice(i, i + WRITE_CHUNK);
    const first = i === 0;
    const last = i + WRITE_CHUNK >= statements.length;
    await repo.batch([...chunk, ...(first || last ? repo.unprocessedStatements(at) : [])]);
    if (!last) await yieldToLoop();
  }
  return result;
}
