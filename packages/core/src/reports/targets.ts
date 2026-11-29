// Decision: whether to hold back on a category this month: what it has cost so far beside the target the household set
import type { AnalysisContext } from "../analysis/context.ts";
import { expectedFor } from "../analysis/expected.ts";
import { type TargetToDay, targetsToDay } from "../analysis/targets.ts";
import { usualToDay } from "../analysis/usual.ts";
import type { CategoryTarget, UserInputs } from "../types.ts";

export interface TargetsReport {
  /** The running month, `YYYY-MM`. */
  month: string;
  /** The day of the month the figures run to. */
  day: number;
  /** The viewer's targets, as stored. */
  targets: CategoryTarget[];
  /** Each target with the month so far, the one most over first. null while the month has no usual figure by day: no figure is drawn beside the target then. */
  figures: TargetToDay[] | null;
}

/** The targets of the viewer beside the running month so far (ADR 0033). It reads the month's own figures and changes none. */
export function targetsReport(ctx: AnalysisContext, inputs: UserInputs): TargetsReport {
  const month = ctx.today.slice(0, 7);
  const day = Number(ctx.today.slice(8, 10));
  const targets = [...(inputs.targets ?? [])];
  const expected = expectedFor(ctx, month);
  return { month, day, targets, figures: expected && targets.length > 0 ? targetsToDay(usualToDay(ctx, expected, day), targets) : null };
}
