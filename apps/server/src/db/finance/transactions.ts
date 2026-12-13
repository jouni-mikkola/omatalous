/**
 * The user's transaction rows as ingestion and the pipeline use them: the whole history, one row, the keys that
 * duplicate detection compares, the statements of an import, and the writes of derived data (categories, merchant
 * names, search text). What the transaction list and the merchant pages read is in transaction-list.ts and
 * merchants.ts.
 */
import { fold, type Transaction } from "@banking/core";
import { stableId } from "../../platform/ids.ts";
import { yieldToLoop } from "../../platform/yield.ts";
import { type Row, type StoredTransaction, str, TX_COLUMNS, TX_COLUMNS_LIGHT, toTransaction } from "../rows.ts";
import { bumpUserDataVersionStatement, NEEDS_REPROCESS } from "../settings-repo.ts";
import type { Statement } from "../types.ts";
import { type FinanceContext, WRITE_CHUNK, writeBatch } from "./context.ts";
import { type BankRowFields, SIGNATURE_COLUMNS, type StoredParty, storedParty } from "./transaction-signatures.ts";

export type RecoveredReference = { key: string; first: string; position: number } | { key: string; first: null; position: null };

/** Rows per read of a whole history. */
const HISTORY_PAGE = 5000;

// A fresh response proves the bank key, but not the account used to hash an old
// payment. A transfer may have passed through several accounts before this one.
// Probe a bounded range for rows predating stored ordinals. If the original id
// cannot be reproduced, keep the index local and export no new origin.
function originalPosition(row: Row, ref: string) {
  const account = String(row.import_account_id ?? row.import_account_hint ?? row.account_id);
  const seed = [account, row.status, "x", ref, ""].join("|");
  const original = row.import_payment_id ?? row.id;
  const first = stableId(seed + "0");
  if (original === first) return { account, first, ordinal: 0 };
  if (row.import_ordinal != null) {
    const ordinal = Number(row.import_ordinal);
    return stableId(seed + ordinal) === original ? { account, first, ordinal } : null;
  }
  for (let ordinal = 1; ordinal < 128; ordinal++) {
    if (stableId(seed + ordinal) === original) return { account, first, ordinal };
  }
  return null;
}

/** An object or array SQLite's json_extract gave as text; a plain string that is no JSON gives null. */
const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/**
 * What the transaction search matches: merchant, counterparty and
 * description folded, so case and the dots of ä, å, ö do not matter. One
 * line per field keeps a search from matching across two fields.
 */
export function searchText(t: Pick<Transaction, "merchant" | "counterparty" | "description">): string {
  return fold([t.merchant, t.counterparty, t.description].filter(Boolean).join("\n"));
}

export class TransactionsRepo {
  constructor(private readonly ctx: FinanceContext) {}

  /**
   * The user's whole history, oldest first (date, then id). Read in pages by the last row seen, with the event
   * loop given back between pages: one query for 45 000 rows held every request for most of a second. A row
   * that changes between two pages is read in whichever state the page found it; the callers either rebuild
   * from a version they read first (the analysis cache) or write only what a guard allows (reprocess).
   */
  async allTransactions(): Promise<StoredTransaction[]> {
    const out: StoredTransaction[] = [];
    for await (const page of this.historyPages(HISTORY_PAGE, false)) out.push(...page.map(toTransaction));
    return out;
  }

  /** The history for the upgrade tasks: every row with the search text it has now, read once. */
  async allTransactionsWithSearchText(): Promise<(StoredTransaction & { searchText: string | null })[]> {
    const out: (StoredTransaction & { searchText: string | null })[] = [];
    for await (const page of this.historyPages(HISTORY_PAGE, true)) out.push(...page.map((r) => ({ ...toTransaction(r), searchText: str(r.search_text) })));
    return out;
  }

  private async *historyPages(size: number, withSearchText: boolean): AsyncGenerator<Row[]> {
    const columns = withSearchText ? `${TX_COLUMNS_LIGHT}, search_text` : TX_COLUMNS_LIGHT;
    let after: { date: string; id: string } | null = null;
    for (;;) {
      const rows: Row[] = after
        ? await this.ctx.db.all<Row>(
            `SELECT ${columns} FROM transactions WHERE user_id = ? AND (booking_date > ? OR (booking_date = ? AND id > ?)) ORDER BY booking_date, id LIMIT ?`,
            [this.ctx.userId, after.date, after.date, after.id, size],
          )
        : await this.ctx.db.all<Row>(`SELECT ${columns} FROM transactions WHERE user_id = ? ORDER BY booking_date, id LIMIT ?`, [this.ctx.userId, size]);
      if (rows.length) yield rows;
      if (rows.length < size) return;
      const last = rows[rows.length - 1]!;
      after = { date: String(last.booking_date), id: String(last.id) };
      await yieldToLoop();
    }
  }

  async getTransaction(id: string): Promise<StoredTransaction | null> {
    const r = await this.ctx.db.first<Row>(`SELECT ${TX_COLUMNS_LIGHT} FROM transactions WHERE id = ? AND user_id = ?`, [id, this.ctx.userId]);
    return r ? toTransaction(r) : null;
  }

  /** The rows of these ids, in no set order; an id of another user or of no row is left out. */
  async transactionsByIds(ids: readonly string[]): Promise<StoredTransaction[]> {
    const out: StoredTransaction[] = [];
    // keeps each statement well under SQLite's bound-parameter limit
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = await this.ctx.db.all<Row>(`SELECT ${TX_COLUMNS_LIGHT} FROM transactions WHERE user_id = ? AND id IN (${chunk.map(() => "?").join(",")})`, [this.ctx.userId, ...chunk]);
      out.push(...rows.map(toTransaction));
    }
    return out;
  }

  /** Booked transactions in a date range, for duplicate detection. */
  async transactionKeys(accountId: string, from: string, to: string): Promise<StoredParty[]> {
    return (
      await this.ctx.db.all<Row>(
        `SELECT id, source, bank_reference_key, ${SIGNATURE_COLUMNS} FROM transactions WHERE user_id = ? AND account_id = ? AND status = 'booked' AND booking_date BETWEEN ? AND ?`,
        [this.ctx.userId, accountId, from, to],
      )
    ).map(storedParty);
  }

  /** A personal export has neither raw responses nor the reference index. Read only the
   * original id inputs of those payments, including occurrences outside the date window. */
  async unindexedPayments(accountId: string, source: string) {
    const rows = await this.ctx.db.all<Row>(
      `SELECT id, import_account_id, import_payment_id, import_ordinal, import_account_hint, status, booking_date, amount_cents, reference, description FROM transactions
       WHERE user_id = ? AND account_id = ? AND source = ? AND raw IS NULL AND bank_reference_key IS NULL`,
      [this.ctx.userId, accountId, source],
    );
    // File twins skipped before an import may leave holes in the occurrence numbers.
    const other = rows.length ? await this.ctx.db.first<Row>(
      "SELECT count(*) AS n FROM transactions WHERE user_id = ? AND account_id = ? AND status = 'booked' AND source <> ?",
      [this.ctx.userId, accountId, source],
    ) : null;
    return {
      skipped: Number(other?.n ?? 0),
      rows: rows.map((r) => ({
        id: String(r.id), original: String(r.import_payment_id ?? r.id), origin: str(r.import_account_id),
        status: String(r.status), day: String(r.booking_date), ordinal: r.import_ordinal == null ? null : Number(r.import_ordinal), hint: str(r.import_account_hint),
        amount: Number(r.amount_cents), reference: str(r.reference), description: str(r.description),
      })),
    };
  }

  /** Rebuilding a local lookup changes no payment fields, ingestion time or user choices. */
  async recoverReferences(accountId: string, source: string, keys: ReadonlyMap<string, RecoveredReference>): Promise<void> {
    await this.batchInChunks([...keys].map(([id, { key, first, position }]) => ({
      sql: `UPDATE transactions SET bank_reference_key = ?,
              import_account_id = CASE WHEN ? IS NOT NULL THEN coalesce(import_account_id, import_account_hint, account_id) ELSE import_account_id END,
              import_first_id = coalesce(?, import_first_id), import_ordinal = coalesce(?, import_ordinal)
            WHERE id = ? AND user_id = ? AND account_id = ? AND source = ? AND raw IS NULL AND bank_reference_key IS NULL`,
      params: [key, first, first, position, id, this.ctx.userId, accountId, source],
    })));
  }

  /** Also find repeated bank references outside the overlap, or after occurrences skipped as file twins. */
  async bookedByReferences(accountId: string, keys: string[]): Promise<StoredParty[]> {
    const found: StoredParty[] = [];
    for (let i = 0; i < keys.length; i += HISTORY_PAGE) {
      const rows = await this.ctx.db.all<Row>(
        `SELECT t.id AS id, t.source, t.bank_reference_key, ${SIGNATURE_COLUMNS}
         FROM json_each(?) AS wanted CROSS JOIN transactions t ON t.bank_reference_key = wanted.value
         WHERE t.user_id = ? AND t.account_id = ? AND t.status = 'booked'`,
        [JSON.stringify(keys.slice(i, i + HISTORY_PAGE)), this.ctx.userId, accountId],
      );
      found.push(...rows.map(storedParty));
    }
    return found;
  }

  /** Latest booked date from one source: CSV rows imported into a bank account must not move the bank's sync window. */
  async latestBookingDate(accountId: string, source: string): Promise<string | null> {
    const r = await this.ctx.db.first<{ d: string | null }>(
      "SELECT MAX(booking_date) AS d FROM transactions WHERE user_id = ? AND account_id = ? AND status = 'booked' AND source = ?",
      [this.ctx.userId, accountId, source],
    );
    return r?.d ?? null;
  }

  /** The earliest booked date from one source: where the bank's history of the account is known to begin, as far as it has been asked. */
  async earliestBookingDate(accountId: string, source: string): Promise<string | null> {
    const r = await this.ctx.db.first<{ d: string | null }>(
      "SELECT MIN(booking_date) AS d FROM transactions WHERE user_id = ? AND account_id = ? AND status = 'booked' AND source = ?",
      [this.ctx.userId, accountId, source],
    );
    return r?.d ?? null;
  }

  /** The account's pending rows: a booked row replaces one, and a category or note the user set on it moves along. */
  async pendingRows(accountId: string): Promise<(StoredParty & { importOrigin: StoredTransaction["importOrigin"]; category: string; categorySource: string; note: string | null; notedAt: string | null })[]> {
    const rows = await this.ctx.db.all<Row>(
      `SELECT id, source, bank_reference_key, ${SIGNATURE_COLUMNS}, import_account_id, import_payment_id, import_ordinal, import_first_id, import_account_hint, category, category_source, n.note, n.noted_at FROM transactions LEFT JOIN transaction_notes n ON n.transaction_id = transactions.id AND n.user_id = transactions.user_id WHERE transactions.user_id = ? AND account_id = ? AND status = 'pending'`,
      [this.ctx.userId, accountId],
    );
    return rows.map((r) => ({
      ...storedParty(r),
      importOrigin: { account: str(r.import_account_id), payment: str(r.import_payment_id), first: str(r.import_first_id), ordinal: r.import_ordinal == null ? null : Number(r.import_ordinal), hint: str(r.import_account_hint) },
      category: String(r.category),
      categorySource: String(r.category_source),
      note: r.note === null ? null : String(r.note),
      notedAt: r.noted_at === null ? null : String(r.noted_at),
    }));
  }

  /** A booking may already exist after a history fetch that kept holds. Never replace a choice made on the booking. */
  carryHoldStatements(hold: string, booked: string): Statement[] {
    const params = [hold, this.ctx.userId, booked, this.ctx.userId];
    return [
      {
        sql: `UPDATE transactions AS b SET category = p.category, category_source = 'user' FROM transactions AS p
              WHERE p.id = ? AND p.user_id = ? AND b.id = ? AND b.user_id = ? AND b.account_id = p.account_id
                AND p.status = 'pending' AND b.status = 'booked' AND p.category_source = 'user' AND b.category_source <> 'user'`,
        params,
      },
      {
        sql: `INSERT INTO transaction_notes (user_id, transaction_id, note, search_text, noted_at)
              SELECT b.user_id, b.id, n.note, n.search_text, n.noted_at FROM transactions AS p
              JOIN transaction_notes AS n ON n.transaction_id = p.id AND n.user_id = p.user_id
              JOIN transactions AS b ON b.account_id = p.account_id
              WHERE p.id = ? AND p.user_id = ? AND b.id = ? AND b.user_id = ? AND p.status = 'pending' AND b.status = 'booked'
              ON CONFLICT (user_id, transaction_id) DO NOTHING`,
        params,
      },
    ];
  }

  /**
   * Inserts new transactions and refreshes bank-provided fields of existing
   * ones. Enrichment (category, transfer flag) is never overwritten here.
   */
  upsertStatements(txs: Omit<StoredTransaction, "userId">[], importedAt: string): Statement[] {
    return txs.map((t) => ({
      sql: `INSERT INTO transactions (${TX_COLUMNS}, search_text, imported_at, bank_reference_key, import_account_id, import_payment_id, import_account_hint, import_ordinal, import_first_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET booking_date = excluded.booking_date, value_date = excluded.value_date,
              amount_cents = excluded.amount_cents, status = excluded.status, counterparty = excluded.counterparty,
              counterparty_iban = excluded.counterparty_iban, description = excluded.description,
              reference = excluded.reference, mcc = excluded.mcc, bank_txn_code = excluded.bank_txn_code,
              merchant = excluded.merchant, purchase_date = excluded.purchase_date, balance_after_cents = excluded.balance_after_cents,
              bank_type = excluded.bank_type, paying_card = excluded.paying_card, counterparty_business_id = excluded.counterparty_business_id, raw = excluded.raw, search_text = excluded.search_text, bank_reference_key = excluded.bank_reference_key
            WHERE transactions.user_id = excluded.user_id`,
      params: [
        t.id, this.ctx.userId, t.accountId, t.bookingDate, t.valueDate, t.amountCents, t.currency, t.status, t.counterparty,
        t.counterpartyIban, t.description, t.reference, t.mcc, t.bankTxnCode ?? null, t.merchant, t.category, t.categorySource,
        t.isTransfer ? 1 : 0, t.source, t.purchaseDate ?? null, t.balanceAfterCents ?? null, t.bankType ?? null, t.payingCard ?? null, t.counterpartyBusinessId ?? null, t.raw, searchText(t), importedAt, t.bankReferenceKey ?? null,
        t.importOrigin ? t.importOrigin.account : t.bankReferenceKey ? t.accountId : null, t.importOrigin?.payment ?? null, t.importOrigin?.hint ?? null,
        t.importOrigin ? t.importOrigin.ordinal : t.bankReferenceKey ? t.bankOrdinal ?? null : null,
        t.importOrigin ? t.importOrigin.first : t.bankFirstId ?? null,
      ],
    }));
  }

  /**
   * Part of the batch that stores imported rows: the rows and "these still need categories" land together, so
   * a process killed before reprocess ran leaves the mark behind. The user's data version moves with the rows too.
   */
  unprocessedStatements(at: string): Statement[] {
    return [
      {
        sql: "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        params: [`${NEEDS_REPROCESS}${this.ctx.userId}`, crypto.randomUUID(), at],
      },
      bumpUserDataVersionStatement(this.ctx.userId, at),
    ];
  }

  /** The mark's current value (null when nothing waits). */
  async unprocessedMark(): Promise<string | null> {
    return (await this.ctx.db.first<{ value: string }>("SELECT value FROM settings WHERE key = ?", [`${NEEDS_REPROCESS}${this.ctx.userId}`]))?.value ?? null;
  }

  /** Clears the mark only if it still has the value it had when reprocess began: rows imported meanwhile keep it set. */
  async clearUnprocessedMark(seen: string | null): Promise<void> {
    if (seen === null) return;
    await this.ctx.db.run("DELETE FROM settings WHERE key = ? AND value = ?", [`${NEEDS_REPROCESS}${this.ctx.userId}`, seen]);
  }

  deletePendingStatement(accountId: string): Statement {
    return { sql: "DELETE FROM transactions WHERE user_id = ? AND account_id = ? AND status = 'pending'", params: [this.ctx.userId, accountId] };
  }

  async batch(statements: Statement[]): Promise<void> {
    await writeBatch(this.ctx.db, statements);
  }

  /**
   * Writes derived data (categories, merchant names, search text) in transactions of a couple of thousand
   * statements, with the event loop given back in between. Each statement is idempotent and the run is repeated
   * by whoever started it, so a stop halfway costs nothing that the next run does not redo. Rows of an import
   * go through `batch` instead: those must land together.
   */
  async batchInChunks(statements: Statement[]): Promise<void> {
    for (let i = 0; i < statements.length; i += WRITE_CHUNK) {
      if (i) await yieldToLoop();
      await this.ctx.db.batch(statements.slice(i, i + WRITE_CHUNK));
    }
  }

  /**
   * The categories of a reprocess in pieces with turns of the event loop between them (one transaction of 60 000 rows
   * holds every request for a second or more), and the user's data version bumped in the last piece. A list read in
   * between may show part of the new categories; the analysis is not built from such rows (`AnalysisCache`).
   */
  async updateEnrichment(txs: Pick<Transaction, "id" | "category" | "categorySource" | "isTransfer">[]): Promise<void> {
    // a hand-set category is never written here, even one set between reprocess's read and this write
    const rows = txs.map(
      (t): Statement =>
        t.categorySource === "user"
          ? { sql: "UPDATE transactions SET is_transfer = ? WHERE id = ? AND user_id = ? AND category_source = 'user'", params: [t.isTransfer ? 1 : 0, t.id, this.ctx.userId] }
          : {
              sql: "UPDATE transactions SET category = ?, category_source = ?, is_transfer = ? WHERE id = ? AND user_id = ? AND category_source != 'user'",
              params: [t.category, t.categorySource, t.isTransfer ? 1 : 0, t.id, this.ctx.userId],
            },
    );
    const bump = bumpUserDataVersionStatement(this.ctx.userId, new Date().toISOString());
    // the version goes with the last piece of rows, not in a piece of its own after another turn of the loop
    const last = rows.length ? rows.length - ((rows.length - 1) % WRITE_CHUNK) - 1 : 0;
    if (last) {
      await this.batchInChunks(rows.slice(0, last));
      await yieldToLoop();
    }
    await this.ctx.db.batch([...rows.slice(last), bump]);
  }

  /** After an upgrade: stored merchant names re-derived with the current normalisation. */
  async updateMerchants(changes: { id: string; merchant: string }[]): Promise<void> {
    await this.batchInChunks(
      changes.map((c) => ({ sql: "UPDATE transactions SET merchant = ? WHERE id = ? AND user_id = ?", params: [c.merchant, c.id, this.ctx.userId] })),
    );
  }

  /**
   * Recomputes search_text where it differs from the stored fields: rows
   * written before it existed, merchant names re-derived by an upgrade, a
   * fold() that changed. Returns how many rows were written.
   */
  async refreshSearchText(): Promise<number> {
    const rows = await this.ctx.db.all<Row>("SELECT id, merchant, counterparty, description, search_text FROM transactions WHERE user_id = ?", [this.ctx.userId]);
    return this.writeSearchText(
      rows.map((r) => ({ id: String(r.id), merchant: String(r.merchant), counterparty: str(r.counterparty), description: str(r.description), searchText: str(r.search_text) })),
    );
  }

  /**
   * Rows of one source fetched before `bank_txn_code` was stored: fills the column from one field of the bank's stored
   * payload, a page at a time. Only that field (`path`, a JSON path into `raw`) leaves the database and goes to
   * `codeOf`, so the payload is neither returned nor logged. A row whose field gives no code, or whose payload does
   * not parse, stays as it is. Returns how many rows got a code.
   */
  async fillBankCodes(source: string, path: string, codeOf: (field: unknown) => string | null): Promise<number> {
    let filled = 0;
    let after = "";
    for (;;) {
      const rows = await this.ctx.db.all<Row>(
        `SELECT id, CASE WHEN json_valid(raw) THEN json_extract(raw, ?) END AS field FROM transactions
         WHERE user_id = ? AND source = ? AND bank_txn_code IS NULL AND raw IS NOT NULL AND id > ? ORDER BY id LIMIT ?`,
        [path, this.ctx.userId, source, after, HISTORY_PAGE],
      );
      const writes: Statement[] = [];
      for (const r of rows) {
        const code = r.field == null ? null : codeOf(parsedJson(String(r.field)));
        if (code) writes.push({ sql: "UPDATE transactions SET bank_txn_code = ? WHERE id = ? AND user_id = ? AND bank_txn_code IS NULL", params: [code, String(r.id), this.ctx.userId] });
      }
      await this.batchInChunks(writes);
      filled += writes.length;
      if (rows.length < HISTORY_PAGE) return filled;
      after = String(rows[rows.length - 1]!.id);
      await yieldToLoop();
    }
  }

  /**
   * Rows of one source fetched before the fields of migration 0039 were stored: fills them from the bank's stored
   * payload, a page at a time. Only the parts of the payload `paths` names (a name and its JSON path into `raw`) leave
   * the database, as one object, and go to `fieldsOf`; the payload is neither returned nor logged. Only a row that has
   * none of the four fields is read, and one whose payload gives none stays as it is. Returns how many rows got a field.
   */
  async fillBankRowFields(source: string, paths: Readonly<Record<string, string>>, fieldsOf: (parts: unknown) => BankRowFields): Promise<number> {
    const names = Object.keys(paths);
    const parts = `json_object(${names.map((name) => `'${name}', json_extract(raw, ?)`).join(", ")})`;
    let filled = 0;
    let after = "";
    for (;;) {
      const rows = await this.ctx.db.all<Row>(
        `SELECT id, CASE WHEN json_valid(raw) THEN ${parts} END AS parts FROM transactions
         WHERE user_id = ? AND source = ? AND purchase_date IS NULL AND balance_after_cents IS NULL AND bank_type IS NULL AND paying_card IS NULL
           AND raw IS NOT NULL AND id > ? ORDER BY id LIMIT ?`,
        [...names.map((name) => paths[name]!), this.ctx.userId, source, after, HISTORY_PAGE],
      );
      const writes: Statement[] = [];
      for (const r of rows) {
        const f = r.parts == null ? null : fieldsOf(parsedJson(String(r.parts)));
        if (!f || (f.purchaseDate == null && f.balanceAfterCents == null && f.bankType == null && f.payingCard == null)) continue;
        writes.push({
          sql: "UPDATE transactions SET purchase_date = ?, balance_after_cents = ?, bank_type = ?, paying_card = ? WHERE id = ? AND user_id = ?",
          params: [f.purchaseDate ?? null, f.balanceAfterCents ?? null, f.bankType ?? null, f.payingCard ?? null, String(r.id), this.ctx.userId],
        });
      }
      await this.batchInChunks(writes);
      filled += writes.length;
      if (rows.length < HISTORY_PAGE) return filled;
      after = String(rows[rows.length - 1]!.id);
      await yieldToLoop();
    }
  }

  /** Only the two possible bank identifiers are read, never the full response. */
  async fillBankReferences(source: string, keyOf: (accountId: string, ref: string) => string): Promise<number> {
    let after = "";
    let filled = 0;
    for (;;) {
      const rows = await this.ctx.db.all<Row>(
        `SELECT id, account_id, status, bank_reference_key, import_account_id, import_account_hint, import_payment_id, import_ordinal,
          CASE WHEN json_type(raw, '$.entry_reference') = 'text' THEN json_extract(raw, '$.entry_reference') END AS entry,
          CASE WHEN json_type(raw, '$.transaction_id') = 'text' THEN json_extract(raw, '$.transaction_id') END AS txn
         FROM transactions WHERE user_id = ? AND source = ? AND (bank_reference_key IS NULL OR import_account_id IS NULL OR import_first_id IS NULL) AND json_valid(raw)
         AND id > ? ORDER BY id LIMIT ?`,
        [this.ctx.userId, source, after, HISTORY_PAGE],
      );
      const writes: Statement[] = [];
      for (const r of rows) {
        const ref = [r.entry, r.txn].find((v): v is string => typeof v === "string" && !!v.trim());
        if (!ref) continue;
        const proof = originalPosition(r, ref);
        if (!proof && r.bank_reference_key) continue;
        writes.push({
          sql: `UPDATE transactions SET bank_reference_key = ?, import_account_id = coalesce(import_account_id, ?),
                import_first_id = coalesce(import_first_id, ?), import_ordinal = coalesce(import_ordinal, ?) WHERE user_id = ? AND id = ? AND (bank_reference_key IS NULL OR import_account_id IS NULL OR import_first_id IS NULL)`,
          params: [keyOf(String(r.account_id), ref), proof?.account ?? null, proof?.first ?? null, proof?.ordinal ?? null, this.ctx.userId, String(r.id)],
        });
      }
      await this.batchInChunks(writes);
      filled += writes.length;
      if (rows.length < HISTORY_PAGE) return filled;
      after = String(rows.at(-1)!.id);
    }
  }

  /**
   * Rows of one source fetched before `counterparty_business_id` was stored: fills it from the parts of the bank's stored
   * payload that `paths` names (as `fillBankRowFields` reads them). Only a payload that mentions an `organisation_id` is
   * read. A row whose payload gives no business id stays as it is. Returns how many rows got one.
   */
  async fillBusinessIds(source: string, paths: Readonly<Record<string, string>>, idOf: (parts: unknown) => string | null): Promise<number> {
    const names = Object.keys(paths);
    const parts = `json_object(${names.map((name) => `'${name}', json_extract(raw, ?)`).join(", ")})`;
    let filled = 0;
    let after = "";
    for (;;) {
      const rows = await this.ctx.db.all<Row>(
        `SELECT id, CASE WHEN json_valid(raw) THEN ${parts} END AS parts FROM transactions
         WHERE user_id = ? AND source = ? AND counterparty_business_id IS NULL AND raw LIKE '%organisation_id%' AND id > ? ORDER BY id LIMIT ?`,
        [...names.map((name) => paths[name]!), this.ctx.userId, source, after, HISTORY_PAGE],
      );
      const writes: Statement[] = [];
      for (const r of rows) {
        const id = r.parts == null ? null : idOf(parsedJson(String(r.parts)));
        if (id) writes.push({ sql: "UPDATE transactions SET counterparty_business_id = ? WHERE id = ? AND user_id = ?", params: [id, String(r.id), this.ctx.userId] });
      }
      await this.batchInChunks(writes);
      filled += writes.length;
      if (rows.length < HISTORY_PAGE) return filled;
      after = String(rows[rows.length - 1]!.id);
      await yieldToLoop();
    }
  }

  /** The same for rows a caller has read already (the upgrade tasks read a history once). */
  async writeSearchText(rows: readonly { id: string; merchant: string; counterparty: string | null; description: string | null; searchText: string | null }[]): Promise<number> {
    const stale: Statement[] = [];
    for (const r of rows) {
      const text = searchText(r);
      if (text !== r.searchText) stale.push({ sql: "UPDATE transactions SET search_text = ? WHERE id = ? AND user_id = ?", params: [text, r.id, this.ctx.userId] });
    }
    await this.batchInChunks(stale);
    return stale.length;
  }

  /** `null` hands the transaction back to the rules (they run right after). */
  async setUserCategory(id: string, category: string | null): Promise<void> {
    await this.ctx.db.run("UPDATE transactions SET category = COALESCE(?, category), category_source = ? WHERE id = ? AND user_id = ?", [
      category,
      category ? "user" : "default",
      id,
      this.ctx.userId,
    ]);
  }
}
