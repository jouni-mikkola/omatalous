/** Rebuild the bank lookup on upgrade without assuming that a restored id belongs to its current account. */
import { stableId } from "../../platform/ids.ts";
import { yieldToLoop } from "../../platform/yield.ts";
import type { Row } from "../rows.ts";
import type { Statement } from "../types.ts";
import type { FinanceContext } from "./context.ts";

const HISTORY_PAGE = 5000;

// A fresh response proves the bank key, but not the account used to hash an old
// payment. A transfer may have passed through several accounts before this one.
type MissingPosition = { id: string; key: string; indexed: boolean };
type MissingSeries = { first: string; account: string; rows: Map<string, MissingPosition[]> };

/** Only the two possible bank identifiers are read, never the full response. */
export async function fillBankReferences(
  ctx: FinanceContext, source: string, keyOf: (accountId: string, ref: string) => string,
  write: (statements: Statement[]) => Promise<void>,
): Promise<number> {
  const pending = new Map<string, MissingSeries>();
  const update = (row: MissingPosition, account: string | null, first: string | null, ordinal: number | null): Statement => ({
    sql: `UPDATE transactions SET bank_reference_key = ?, import_account_id = coalesce(import_account_id, ?),
          import_first_id = coalesce(import_first_id, ?), import_ordinal = coalesce(import_ordinal, ?)
          WHERE user_id = ? AND id = ? AND (bank_reference_key IS NULL OR import_account_id IS NULL OR import_first_id IS NULL)`,
    params: [row.key, account, first, ordinal, ctx.userId, row.id],
  });
  let after = "";
  let filled = 0;
  for (;;) {
    const rows = await ctx.db.all<Row>(
      `SELECT id, account_id, status, bank_reference_key, import_account_id, import_account_hint, import_payment_id, import_ordinal,
        CASE WHEN json_type(raw, '$.entry_reference') = 'text' THEN json_extract(raw, '$.entry_reference') END AS entry,
        CASE WHEN json_type(raw, '$.transaction_id') = 'text' THEN json_extract(raw, '$.transaction_id') END AS txn
       FROM transactions WHERE user_id = ? AND source = ? AND (bank_reference_key IS NULL OR import_account_id IS NULL OR import_first_id IS NULL) AND json_valid(raw)
       AND id > ? ORDER BY id LIMIT ?`,
      [ctx.userId, source, after, HISTORY_PAGE],
    );
    const writes: Statement[] = [];
    for (const r of rows) {
      const ref = [r.entry, r.txn].find((v): v is string => typeof v === "string" && !!v.trim());
      if (!ref) continue;
      const row = { id: String(r.id), key: keyOf(String(r.account_id), ref), indexed: !!r.bank_reference_key };
      const account = String(r.import_account_id ?? r.import_account_hint ?? r.account_id);
      const seed = [account, r.status, "x", ref, ""].join("|");
      const original = String(r.import_payment_id ?? r.id);
      const first = stableId(seed + "0");
      const ordinal = Number(r.import_ordinal ?? 0);
      if (first === original || (ordinal && stableId(seed + ordinal) === original)) {
        writes.push(update(row, account, first, first === original ? 0 : ordinal));
        continue;
      }
      // The ids are in hash order. Keep only the exceptional rows across
      // pages and number each of their series once, in occurrence order.
      let series = pending.get(seed);
      if (!series) pending.set(seed, (series = { account, first, rows: new Map() }));
      const previous = series.rows.get(original);
      if (previous) previous.push(row);
      else series.rows.set(original, [row]);
    }
    await write(writes);
    filled += writes.length;
    if (rows.length < HISTORY_PAGE) break;
    after = String(rows.at(-1)!.id);
    await yieldToLoop();
  }
  if (!pending.size) return filled;
  // A past run may have committed only the beginning of a series. Its
  // verified positions do not consume the allowance for missing positions.
  const known = new Map<string, Set<number>>();
  for (const { first } of pending.values()) known.set(first, new Set());
  const done = await ctx.db.all<Row>(
    `SELECT import_first_id, import_ordinal FROM transactions
     WHERE user_id = ? AND source = ? AND import_ordinal > 0
       AND import_first_id IN (SELECT value FROM json_each(?))`,
    [ctx.userId, source, JSON.stringify([...known.keys()])],
  );
  for (const row of done) known.get(String(row.import_first_id))!.add(Number(row.import_ordinal));
  const writes: Statement[] = [];
  let work = 0;
  for (const [seed, series] of pending) {
    // Only gaps cost a probe. There is no upper limit on genuine repeats.
    const earlier = known.get(series.first)!;
    let gaps = 128;
    for (let n = 1; series.rows.size && gaps; n++) {
      if (++work % 2000 === 0) await yieldToLoop();
      const original = stableId(seed + n);
      const copies = series.rows.get(original);
      if (!copies) {
        if (!earlier.has(n)) gaps--;
        continue;
      }
      series.rows.delete(original);
      for (const row of copies) writes.push(update(row, series.account, series.first, n));
    }
    // A local lookup still works without claiming an unproved origin on export.
    for (const copies of series.rows.values()) for (const row of copies) if (!row.indexed) writes.push(update(row, null, null, null));
  }
  await write(writes);
  return filled + writes.length;
}
