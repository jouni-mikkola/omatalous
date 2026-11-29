/** The user's notes on their own rows ("what was this payment?"). Own rows only: a note names a row the user owns. */
import { fold } from "@banking/core";
import type { Row } from "../rows.ts";
import type { Statement } from "../types.ts";
import type { FinanceContext } from "./context.ts";

export class NotesRepo {
  constructor(private readonly ctx: FinanceContext) {}

  /** The notes on the given rows, by row id; a row with no note is not in the map. */
  async notesOf(ids: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const rows = await this.ctx.db.all<Row>(
        `SELECT transaction_id, note FROM transaction_notes WHERE user_id = ? AND transaction_id IN (${chunk.map(() => "?").join(",")})`,
        [this.ctx.userId, ...chunk],
      );
      for (const r of rows) out.set(String(r.transaction_id), String(r.note));
    }
    return out;
  }

  /** Writes the note on one of the user's rows, or takes it away with null. False: the user has no such row. */
  async setNote(transactionId: string, note: string | null, at: string): Promise<boolean> {
    if (note === null) {
      await this.ctx.db.run("DELETE FROM transaction_notes WHERE user_id = ? AND transaction_id = ?", [this.ctx.userId, transactionId]);
      return !!(await this.ctx.db.first<Row>("SELECT 1 FROM transactions WHERE id = ? AND user_id = ?", [transactionId, this.ctx.userId]));
    }
    const put = this.putStatement(transactionId, note, at);
    return (await this.ctx.db.run(put.sql, put.params)).changes > 0;
  }

  /** The statement that stores a note on a row of the user's; it writes nothing when the user has no such row. */
  putStatement(transactionId: string, note: string, at: string): Statement {
    return {
      sql: `INSERT INTO transaction_notes (user_id, transaction_id, note, search_text, noted_at)
            SELECT ?, id, ?, ?, ? FROM transactions WHERE id = ? AND user_id = ?
            ON CONFLICT (user_id, transaction_id) DO UPDATE SET note = excluded.note, search_text = excluded.search_text, noted_at = excluded.noted_at`,
      params: [this.ctx.userId, note, fold(note), at, transactionId, this.ctx.userId],
    };
  }
}
