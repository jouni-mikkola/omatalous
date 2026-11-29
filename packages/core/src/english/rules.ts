/** The English table of the rule preview; the Finnish one it must match is in ../messages-rules.ts. */
import type { FI_RULES } from "../messages-rules.ts";

export const EN_RULES: Record<keyof typeof FI_RULES, string> = {
  "rule.preview_one": "Matches {count} transaction, e.g. {examples}.",
  "rule.preview_many": "Matches {count} transactions, e.g. {examples}.",
  "rule.preview_none": "No matches",
};
