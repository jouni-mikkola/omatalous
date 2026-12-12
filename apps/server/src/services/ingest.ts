import { addDays, daysBetween, fillEnvelopeMerchants, fold, isCardEnvelopeOnly, mergeMerchantVariants, normalizeMerchant, type RawTransaction, REFUND_WINDOW_DAYS, UNKNOWN_MERCHANT } from "@banking/core";
import { type FinanceRepo, rowSignature, type StoredParty, WRITE_CHUNK } from "../db/finance-repo.ts";
import type { StoredTransaction } from "../db/rows.ts";
import { yieldToLoop } from "../platform/yield.ts";
import { UpstreamError } from "../platform/errors.ts";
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
  identityDescription?: string;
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
  // A booked row can replace a pending row stored before a correction to the bank text reader.
  if (a.counterparty === b.counterparty && (!a.source || !FILE_SOURCES.has(a.source)) && (!b.source || !FILE_SOURCES.has(b.source))) {
    if (a.identityDescription && a.identityDescription === b.description) return true;
    if (b.identityDescription && b.identityDescription === a.description) return true;
  }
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
export async function ingestTransactions(repo: FinanceRepo, accountId: string, raws: readonly RawTransaction[], source: string, opts: { keepPending?: boolean; protectPending?: boolean } = {}): Promise<IngestResult> {
  const booked = raws.filter((r) => r.status === "booked");
  const pending = raws.filter((r) => r.status === "pending");
  const result: IngestResult = { fetched: raws.length, inserted: 0, updated: 0, skipped: 0, replaced: 0, pending: 0, changed: 0 };

  // Bare card charges borrow a name from the same day. Refunds can refer to an earlier payment.
  const dates = booked.map((r) => r.bookingDate);
  for (const r of raws) {
    if (!isCardEnvelopeOnly(r.counterparty, r.description)) continue;
    if (r.status === "pending") dates.push(r.bookingDate);
    if (r.amountCents > 0) dates.push(addDays(r.bookingDate, -REFUND_WINDOW_DAYS));
  }
  dates.sort();
  const existing = dates.length ? await repo.transactionKeys(accountId, dates[0]!, dates[dates.length - 1]!) : [];
  const existingSignature = new Map(existing.map((e) => [e.id, e.signature]));
  const existingIds = new Set(existingSignature.keys());

  // ids first: the occurrence counter numbers identical rows in the order they came
  const seenBase = new Map<string, number>();
  const entries: { r: RawTransaction; id: string; party: Party }[] = [];
  for (const r of [...booked, ...pending]) {
    // a first sync or a big CSV is tens of thousands of rows: give the event loop back now and then
    if (entries.length % 2000 === 1999) await yieldToLoop();
    const base = r.externalId
      ? `x|${r.externalId}`
      : `c|${r.bookingDate}|${r.amountCents}|${fold(r.counterparty ?? "")}|${fold(r.identityDescription ?? r.description ?? "")}`;
    const occurrence = seenBase.get(base) ?? 0;
    seenBase.set(base, occurrence + 1);
    const id = stableId(`${accountId}|${r.status}|${base}|${occurrence}`);
    entries.push({ r, id, party: { merchant: normalizeMerchant(r.counterparty, r.description), counterparty: r.counterparty, description: r.description, identityDescription: r.identityDescription, source } });
  }

  // An upgrade resolves spellings across the whole history and moves the member's rules with them.
  // A short re-fetch sees only a slice of the votes. Keep the resolved name on unchanged bank text,
  // both as a vote for new rows and as the key the member's existing rules and marks refer to.
  const stored = await repo.pendingRows(accountId);
  const prior = new Map([...existing, ...stored].map((s) => [s.id, s]));
  const resolved = new Map<string, string>();
  for (const e of entries) {
    const saved = prior.get(e.id);
    if (!saved || saved.source !== source || saved.merchant === UNKNOWN_MERCHANT) continue;
    if (saved.counterparty !== e.r.counterparty || (saved.description ?? "").trim().replace(/\s+/g, " ") !== (e.r.description ?? "").trim().replace(/\s+/g, " ")) continue;
    if (isCardEnvelopeOnly(e.r.counterparty, e.r.description)) continue;
    resolved.set(e.id, saved.merchant);
    e.party.merchant = saved.merchant;
  }

  // a row of only a card's currency, country and city takes the merchant of the same card's row of the same sum
  const importIds = new Set(entries.map((e) => e.id));
  const otherStored = existing.filter((e) => !importIds.has(e.id));
  const filled = fillEnvelopeMerchants([
    ...otherStored.map((e) => ({ ...e, accountId })),
    ...entries.map((e) => ({ id: e.id, accountId, bookingDate: e.r.bookingDate, amountCents: e.r.amountCents, counterparty: e.r.counterparty, description: e.r.description, merchant: e.party.merchant })),
  ]);
  for (const e of entries) {
    const donor = filled.get(e.id);
    if (!donor) continue;
    e.party.merchant = donor;
  }

  // Count each row once. The full history includes the rows of this window and its previous holds.
  const established = await repo.merchantCounts();
  const history = new Map(established);
  for (const old of prior.values()) {
    if (opts.keepPending && !existingIds.has(old.id)) continue;
    const count = history.get(old.merchant) ?? 0;
    if (count > 1) history.set(old.merchant, count - 1);
    else history.delete(old.merchant);
  }
  const variants = mergeMerchantVariants([...otherStored, ...entries.map((e) => ({ id: e.id, merchant: e.party.merchant }))], history, established);
  for (const e of entries) e.party.merchant = resolved.get(e.id) ?? variants.get(e.id) ?? e.party.merchant;

  // Rows stored for the same day and amount that this import does not name: a new row is a duplicate only if it is one
  // of them. Another source's rows qualify. So do rows of the same source from an earlier import, which the same
  // purchase reaches under another id when the file has another layout. A row with the bank's own id is never a twin of
  // a same-source row, because two ids are two payments.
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

  // pending rows that a booked row replaces: those in this answer, and those already stored
  const takenStored = new Set<string>();
  const droppedPending = new Set<string>();
  const pendingEntries = entries.filter((e) => e.r.status === "pending");
  type Candidate = { id: string; r: RawTransaction; party: Party };
  /** The note of a stored pending row that a row of this answer takes over, by the id of the row that takes it. */
  const carriedNotes = new Map<string, { note: string; notedAt: string }>();
  const carryNote = (id: string, from: { note: string | null; notedAt: string | null } | undefined) => {
    if (from?.note && from.notedAt) carriedNotes.set(id, { note: from.note, notedAt: from.notedAt });
  };
  /** Stored pending rows the user categorised or wrote a note on, with the row's amount and party, dated `from` to `to` days before it. */
  const storedLike = (e: Candidate, from: number, to: number) =>
    stored.filter((p) => {
      const days = daysBetween(p.bookingDate, e.r.bookingDate);
      return !takenStored.has(p.id) && (p.categorySource === "user" || p.note !== null) && p.amountCents === e.r.amountCents && days >= from && days <= to && sameParty(p, e.party);
    });
  /**
   * A new booked row replaces the pending row it is dated on or up to a week after: one in this answer
   * (dropped) or one stored. Returns the user's category on that pending row. The sync replaces all stored
   * pending rows, so a stored one only hands its category over, and a few days either way are allowed there.
   */
  const replaceOldPending = (e: Candidate): string | null => {
    const inAnswer = closest(
      pendingEntries
        .filter((p) => {
          const days = daysBetween(p.r.bookingDate, e.r.bookingDate);
          return !droppedPending.has(p.id) && p.r.amountCents === e.r.amountCents && days >= 0 && days <= BOOKING_DELAY_DAYS && sameParty(p.party, e.party);
        })
        .map((p) => ({ ...p.party, id: p.id })),
      e.party,
    );
    if (inAnswer) droppedPending.add(inAnswer.id);
    const sameRow = inAnswer ? stored.find((p) => p.id === inAnswer.id && !takenStored.has(p.id)) : undefined;
    const row = sameRow ?? closest(storedLike(e, -BOOKING_DELAY_DAYS, BOOKING_DELAY_DAYS), e.party);
    if (row) takenStored.add(row.id);
    carryNote(e.id, row);
    return row?.categorySource === "user" ? row.category : null;
  };

  const rows: Omit<StoredTransaction, "userId">[] = [];
  for (const [i, entry] of entries.entries()) {
    if (i % 2000 === 1999) await yieldToLoop();
    const { r, id, party } = entry;
    let userCategory: string | null = null;
    if (r.status === "booked") {
      if (existingIds.has(id)) {
        result.updated++;
      } else {
        const key = `${r.bookingDate}|${r.amountCents}`;
        const candidates = [...(others.get(key) ?? []), ...(r.externalId ? [] : (earlier.get(key) ?? []))];
        const twin = closest(candidates.filter((o) => !usedOthers.has(o.id) && sameParty(o, party)), party);
        if (twin) {
          usedOthers.add(twin.id);
          result.skipped++;
          continue;
        }
        result.inserted++;
        if (!opts.keepPending) userCategory = replaceOldPending(entry);
      }
    } else {
      if (droppedPending.has(id)) {
        result.replaced++;
        continue;
      }
      result.pending++;
      // a pending row sent again keeps the user's category, also when the bank changed its identity or text a little
      const same = stored.find((p) => p.id === id);
      const moved = same ?? closest(storedLike(entry, -BOOKING_DELAY_DAYS, BOOKING_DELAY_DAYS), party);
      if (moved) takenStored.add(moved.id);
      carryNote(id, moved);
      userCategory = moved?.categorySource === "user" ? moved.category : null;
    }

    const row: Omit<StoredTransaction, "userId"> = {
      id,
      accountId,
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
  // A refused row or unknown currency may be the booking of a hold. Even an apparent match
  // by amount and shop can be a second purchase. An unchanged, still open hold is safe.
  if (opts.protectPending && !opts.keepPending) {
    const kept = new Map(pendingRows.map((r) => [r.id, rowSignature(r)]));
    if (stored.some((p) => (p.categorySource === "user" || p.note !== null) && kept.get(p.id) !== p.signature)) {
      throw new UpstreamError("An incomplete bank answer would remove a marked hold", "Emme voineet lukea pankin vastausta.");
    }
  }
  const pendingChanged = !opts.keepPending && (pendingRows.length !== storedPending.size || pendingRows.some((r) => storedPending.get(r.id) !== rowSignature(r)));
  const writes = [...bookedRows, ...(pendingChanged ? pendingRows : [])];
  result.changed = writes.length + (pendingChanged ? storedPending.size : 0);
  if (!pendingChanged && !writes.length) return result;

  const at = new Date().toISOString();
  const statements = [...(pendingChanged ? [repo.deletePendingStatement(accountId)] : []), ...repo.upsertStatements(writes, at)];
  // the delete above takes the notes of the pending rows with it: a note on a row that is replaced, or sent again, is
  // written on the row that takes over, after the rows are stored
  for (const row of writes) {
    const carried = carriedNotes.get(row.id);
    if (carried) statements.push(repo.putNoteStatement(row.id, carried.note, carried.notedAt));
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
