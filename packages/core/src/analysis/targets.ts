/**
 * Decision: whether a month so far is over what the household wants a category to cost (ADR 0033). A target is an
 * input: it moves no category, usual figure or report, and nothing else reads it.
 */
import type { CategoryTarget } from "../types.ts";
import type { UsualToDay } from "./usual.ts";

/** A category's target beside its spending of the month so far and its usual to the same day. */
export interface TargetToDay {
  category: string;
  /** The household's monthly target, in cents. */
  targetCents: number;
  /** Spent on the month's days so far (`usualToDay`'s own figure, not summed again). */
  spentCents: number;
  /** The category's usual to the same day, for the line beside the target. */
  usualCents: number;
  /** How far the month so far is over the target, in cents; 0 while at or under it. */
  overCents: number;
}

/** Each target with what its category has cost so far (`usualToDay`), the one most over first. A category with no spending counts 0. */
export function targetsToDay(usual: readonly UsualToDay[], targets: readonly CategoryTarget[]): TargetToDay[] {
  const by = new Map(usual.map((u) => [u.category, u] as const));
  return targets
    .map((t): TargetToDay => {
      const u = by.get(t.category);
      const spentCents = u?.cents ?? 0;
      return { category: t.category, targetCents: t.monthlyCents, spentCents, usualCents: u?.usualCents ?? 0, overCents: Math.max(0, spentCents - t.monthlyCents) };
    })
    .sort((a, b) => b.overCents - a.overCents || a.category.localeCompare(b.category));
}
