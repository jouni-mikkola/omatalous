/** What a rule that is not saved yet would take: the preview under the form of Tapahtumat > Säännöt. Reads only. */
import { type CategoryRule, categorizeInDirection, compileRules, namesUnknownMerchant, type RuleField } from "@banking/core";
import type { Services } from "./context.ts";

const EXAMPLES = 3;

export interface RulePreview {
  count: number;
  /** Up to three merchant names among the rows it takes. */
  examples: string[];
}

/**
 * The user's own rows that the rule would take, tested with the compiled rule the pipeline would run (a rule of
 * spending passes money in by, as `categorizeInDirection` reads it). A rule for the unnamed merchant takes none, as
 * `compileRules` drops it.
 */
export async function previewRule(s: Services, userId: string, rule: { field: RuleField; pattern: string; category: string }): Promise<RulePreview> {
  const candidate: CategoryRule = { id: 0, ...rule, priority: 10 };
  if (namesUnknownMerchant(candidate)) return { count: 0, examples: [] };
  const compiled = compileRules([candidate]).filter((r) => r.byUser);
  const repo = s.finance(userId);
  const [rows, accounts] = await Promise.all([repo.allTransactions(), repo.listAccounts()]);
  const debts = new Set(accounts.filter((a) => a.type === "credit_card" || a.type === "loan").map((a) => a.id));
  const names = new Set<string>();
  let count = 0;
  for (const t of rows) {
    if (t.userId !== userId || t.isTransfer) continue;
    const onDebtAccount = t.amountCents > 0 && debts.has(t.accountId);
    if (!categorizeInDirection(onDebtAccount ? { ...t, onDebtAccount } : t, compiled).byUser) continue;
    count++;
    if (names.size < EXAMPLES && t.merchant) names.add(t.merchant);
  }
  return { count, examples: [...names] };
}
