/**
 * What "all of this merchant" would do before it is saved, for the line in an opened row of Tapahtumat. Read only.
 */
import { categorizeInDirection, compileRules } from "@banking/core";
import { UserError } from "../platform/errors.ts";
import type { Services } from "./context.ts";

/**
 * The merchant's own rows the rule would move: those not set by hand. With a category the count is the rows the compiled
 * merchant rule gives a different category (the rule `setMerchantRule` writes, tested the way a reprocess tests it), so
 * it equals the `changed` of the save less the row the user edits. Without one it is every row not set by hand.
 */
export async function merchantPreview(s: Services, userId: string, merchant: string, category: string | null): Promise<{ count: number }> {
  const repo = s.finance(userId);
  const rows = (await repo.transactionsOfMerchants([merchant])).filter((t) => t.categorySource !== "user");
  if (category === null) return { count: rows.length };
  const rule = compileRules([{ field: "merchant_exact", pattern: merchant, category, priority: 5 }]).filter((r) => r.byUser);
  if (rule.length === 0) throw new UserError("Virheellinen kauppiaan nimi.");
  const accounts = await repo.listAccounts();
  const count = rows.filter((t) => {
    const result = categorizeInDirection(t, rule, accounts);
    return result.byUser === true && result.category !== t.category;
  }).length;
  return { count };
}
