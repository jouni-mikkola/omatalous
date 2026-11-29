/**
 * A bank row the household split between categories (ADR 0032): the parts the user stored, and the one place that
 * reads them. `expandParts` runs where the analysis context is built, so every figure after it sees only rows.
 * Decision: the household says where the money of one payment went, and every figure follows without a code of its own.
 */
import { getCategory, isKnownCategory } from "./categories.ts";
import type { Transaction } from "./types.ts";

/** One part of a split row. `seq` counts from 0 and orders the parts. */
export interface TransactionPart {
  transactionId: string;
  seq: number;
  amountCents: number;
  category: string;
}

/** The most parts one row can have. */
export const MAX_ROW_PARTS = 20;

/** The id of the row a part is read as. */
export const partRowId = (transactionId: string, seq: number): string => `${transactionId}:${seq}`;

export type SplitProblem = "row" | "count" | "category" | "amount" | "sum";

/** Only a booked payment out on a spending category is split: a transfer, debt, saved or income row has one flow and keeps it, and a pending row is replaced by the next sync. */
export function canSplit(row: Pick<Transaction, "amountCents" | "category" | "isTransfer" | "status">): boolean {
  return row.status !== "pending" && !row.isTransfer && row.amountCents < 0 && isKnownCategory(row.category) && getCategory(row.category).kind === "expense";
}

/** What is wrong with these parts for this row, or null when they add up to the row in whole cents and each stays in consumption. */
export function splitProblem(row: Pick<Transaction, "amountCents" | "category" | "isTransfer" | "status">, parts: readonly Pick<TransactionPart, "amountCents" | "category">[]): SplitProblem | null {
  if (!canSplit(row)) return "row";
  if (parts.length < 2 || parts.length > MAX_ROW_PARTS) return "count";
  if (parts.some((p) => !isKnownCategory(p.category) || getCategory(p.category).kind !== "expense")) return "category";
  // each part has the sign of the row, so none is 0 and none turns money out into money in
  if (parts.some((p) => !Number.isSafeInteger(p.amountCents) || p.amountCents >= 0)) return "amount";
  return parts.reduce((sum, p) => sum + p.amountCents, 0) === row.amountCents ? null : "sum";
}

/**
 * The rows with each split row replaced by one row per part: same date, merchant and account, the part's amount and
 * category (set by the user), the id `<id>:<seq>`. A row whose parts no longer add up to it (a sync changed its amount,
 * a view cut it to a share) or that is no longer a spending row stays whole.
 */
export function expandParts<T extends Transaction>(rows: readonly T[], parts: readonly TransactionPart[]): T[] {
  if (!parts.length) return rows.slice();
  const byRow = new Map<string, TransactionPart[]>();
  for (const p of parts) byRow.set(p.transactionId, [...(byRow.get(p.transactionId) ?? []), p]);
  return rows.flatMap((row) => {
    const own = byRow.get(row.id)?.sort((a, b) => a.seq - b.seq);
    if (!own || splitProblem(row, own) !== null) return [row];
    return own.map((p): T => ({ ...row, id: partRowId(row.id, p.seq), amountCents: p.amountCents, category: p.category, categorySource: "user" }));
  });
}
