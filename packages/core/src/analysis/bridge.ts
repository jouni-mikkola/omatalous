// Decision: is the household saving, over which complete months
/**
 * The one savings rate. The bar of where the income went is drawn by `bridgeView` from the totals of a period; the rate
 * is told from complete months only.
 */
import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { messageIn } from "../messages.ts";
import { monthEnd } from "../dates.ts";
import { type AnalysisContext, spendRows } from "./context.ts";
import { totalsOf } from "./flows.ts";
import { toDayRange } from "./period.ts";
import { isCompleteMonth } from "./usual.ts";

/** The savings rate of a run of months, and which months it is told from (`savingsRateOf`). */
interface SavingsRate {
  /** Saved / income over the complete months of the run; null without a complete month or without income. */
  rate: number | null;
  /** The months the rate is told from: the complete ones of the run, oldest first. */
  months: string[];
  /** "Säästöaste, viimeiset 12 kuukautta": the name of the figure with its window. */
  label: string;
}

/**
 * The one savings rate: pooled over the complete months among `months` (`isCompleteMonth`), from the rows the
 * overview's bridge reads. A month that is running, or that the history covers only in part, is left out, so no view
 * tells the rate of a month with half its income missing.
 */
export function savingsRateOf(ctx: AnalysisContext, months: readonly string[], lang: Language = DEFAULT_LANGUAGE): SavingsRate {
  const complete = months.filter((m) => isCompleteMonth(ctx, m));
  const totals = totalsOf(complete.flatMap((m) => spendRows(ctx, toDayRange({ from: `${m}-01`, to: monthEnd(m) })).map((t) => t.flows)));
  return { rate: complete.length ? totals.savingsRate : null, months: complete, label: complete.length === 1 ? messageIn(lang, "opt.sit_saving_one") : messageIn(lang, "opt.sit_saving_many", { n: complete.length }) };
}
