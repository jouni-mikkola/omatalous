/** Which of the user's own rules gave a row its category, for the row's detail. */
import { type CategorizeInput, compileRules, type CompiledRule } from "./categorize.ts";
import { categorizeInDirection } from "./categorize-direction.ts";
import { fieldText } from "./categorize-text.ts";
import type { Account } from "./types.ts";

/** The built-in rules, which the direction stage reads after the user's: money in under a rule of spending is read by them. */
const BUILTIN_RULES = compileRules([]);

/**
 * The words of the text that made the app's own rule give a row its category: the first built-in rule that takes the
 * row decides, and it names its word when it is a word rule. null when that rule gives another category (a later step
 * of the pipeline moved the row), reads no word, or none takes the row. `accounts` and the flags of `input` are the
 * pipeline's, since several rules read the household's holders and whether the row sits on a debt account.
 */
export function builtinWordOf(input: CategorizeInput, category: string, accounts: readonly Account[] = []): string | null {
  for (const rule of BUILTIN_RULES) {
    const result = categorizeInDirection(input, [rule], accounts);
    if (result.source !== "rule") continue;
    return result.category === category ? (rule.word?.(fieldText(input, "any", false)) ?? null) : null;
  }
  return null;
}

/**
 * The user's own rule that gave a row its category: the first of their rules (compiled with `compileRules`) that takes
 * the row, when it gives the category the row has. The user's rules run before every built-in one, so that rule decided.
 * null when none takes the row or the category came from a later step. `categorizeInDirection` does the matching, as the
 * pipeline does, so a rule of spending that the pipeline passed by for money in is passed by here too; the rules are
 * tried one by one only for a row that one of them took.
 */
export function ownRuleOf(input: CategorizeInput, category: string, ownRules: readonly CompiledRule[]): CompiledRule | null {
  const own = ownRules.filter((r) => r.byUser);
  const all = categorizeInDirection(input, [...own, ...BUILTIN_RULES]);
  if (!all.byUser || all.category !== category) return null;
  // the rule alone must give the row's category too: an earlier rule of spending that the direction stage passed by for money in still reads as the user's when the built-in rules file the row under spending as well
  const givesCategory = (r: CompiledRule) => {
    const alone = categorizeInDirection(input, [r, ...BUILTIN_RULES]);
    return alone.byUser && alone.category === category;
  };
  return own.find(givesCategory) ?? null;
}
