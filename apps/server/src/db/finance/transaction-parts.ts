/**
 * The parts of the user's own rows the household split between categories (ADR 0032). Own rows only: every statement
 * names `ctx.userId`, and a part is written only under a row of that user's (the insert reads the row by user id and id).
 */
import type { TransactionPart } from "@banking/core";
import type { Row } from "../rows.ts";
import type { FinanceContext } from "./context.ts";

export class TransactionPartsRepo {
  constructor(private readonly ctx: FinanceContext) {}

  /** Every part of the user, by row and number: what the analysis expands the rows with. */
  async allParts(): Promise<TransactionPart[]> {
    const rows = await this.ctx.db.all<Row>("SELECT transaction_id, seq, amount_cents, category FROM transaction_parts WHERE user_id = ? ORDER BY transaction_id, seq", [this.ctx.userId]);
    return rows.map(partOf);
  }

  async partsOf(transactionId: string): Promise<TransactionPart[]> {
    const rows = await this.ctx.db.all<Row>("SELECT transaction_id, seq, amount_cents, category FROM transaction_parts WHERE user_id = ? AND transaction_id = ? ORDER BY seq", [this.ctx.userId, transactionId]);
    return rows.map(partOf);
  }

  /** Replaces the parts of one of the user's rows with these, numbered from 0 in the order given, in one transaction. A row of another user is not written. */
  async replaceParts(transactionId: string, parts: readonly Pick<TransactionPart, "amountCents" | "category">[]): Promise<void> {
    await this.ctx.db.batch([
      { sql: "DELETE FROM transaction_parts WHERE user_id = ? AND transaction_id = ?", params: [this.ctx.userId, transactionId] },
      ...parts.map((p, seq) => ({
        sql: "INSERT INTO transaction_parts (user_id, transaction_id, seq, amount_cents, category) SELECT user_id, id, ?, ?, ? FROM transactions WHERE user_id = ? AND id = ?",
        params: [seq, p.amountCents, p.category, this.ctx.userId, transactionId],
      })),
    ]);
  }

  async clearParts(transactionId: string): Promise<boolean> {
    const done = await this.ctx.db.run("DELETE FROM transaction_parts WHERE user_id = ? AND transaction_id = ?", [this.ctx.userId, transactionId]);
    return done.changes > 0;
  }
}

const partOf = (r: Row): TransactionPart => ({ transactionId: String(r.transaction_id), seq: Number(r.seq), amountCents: Number(r.amount_cents), category: String(r.category) });
