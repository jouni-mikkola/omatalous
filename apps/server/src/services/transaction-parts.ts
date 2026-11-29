/**
 * The split of one of the user's rows between spending categories (ADR 0032). Core trusts the parts it is given, so
 * this is where they are bounded: at least two, whole cents with the row's sign, spending categories, adding up to the
 * row's amount. Another member's row, and a row that is none of the user's, is a row nobody has.
 */
import { MAX_ROW_PARTS, splitProblem, type TransactionPart } from "@banking/core";
import { NotFound, UserError } from "../platform/errors.ts";
import { strictObject } from "../platform/validate.ts";
import type { Services } from "./context.ts";
import { reprocess } from "./enrich.ts";

type Given = Pick<TransactionPart, "amountCents" | "category">;

const REFUSALS = {
  row: "Vain kulutusrivin voi jakaa osiin.",
  count: "Jaossa pitää olla vähintään kaksi osaa.",
  category: "Jokaisen osan pitää olla kulutuskategoriassa.",
  amount: "Osan summan pitää olla meno eikä nolla.",
  sum: "Osien summan pitää olla rivin summa.",
} as const;

/** The body of a split: a list of parts, each with its amount in cents and its category. */
export function parseParts(value: unknown): Given[] {
  const list = (typeof value === "object" && value !== null ? (value as { parts?: unknown }).parts : undefined);
  if (!Array.isArray(list) || list.length > MAX_ROW_PARTS) throw new UserError(REFUSALS.count);
  return list.map((p): Given => {
    const part = strictObject(p, ["amountCents", "category"] as const);
    if (typeof part.amountCents !== "number" || !Number.isSafeInteger(part.amountCents) || typeof part.category !== "string") throw new UserError(REFUSALS.amount);
    return { amountCents: part.amountCents, category: part.category };
  });
}

export async function splitTransaction(s: Services, userId: string, id: string, parts: readonly Given[]): Promise<{ parts: TransactionPart[] }> {
  const repo = s.finance(userId);
  const tx = await repo.getTransaction(id);
  if (!tx) throw new NotFound("Tapahtumaa ei löydy.");
  const problem = splitProblem(tx, parts);
  if (problem) throw new UserError(REFUSALS[problem]);
  await repo.replaceTransactionParts(id, parts);
  await reprocess(repo, s.settings);
  return { parts: await repo.transactionPartsOf(id) };
}

export async function clearSplit(s: Services, userId: string, id: string): Promise<void> {
  const repo = s.finance(userId);
  if (!(await repo.clearTransactionParts(id))) throw new NotFound("Tapahtumaa ei löydy.");
  await reprocess(repo, s.settings);
}
