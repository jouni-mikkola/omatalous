/**
 * Bought with credit: the part of a large purchase that a loan drawn just before it paid. A household that draws
 * 20 000 € and buys a car for 13 000 € did not spend 13 000 € of its income that month; the lender paid, and the
 * household pays the lender in the months after (Velanhoito). Money has no label, so the pairing is a rule: a draw of
 * at least `FINANCED_MIN_DRAW_CENTS` pays the large purchases (`largePurchases`) of its own day and the
 * `FINANCED_DAYS` days after it, largest first, up to the drawn sum. A purchase keeps its category and stays
 * spending; the views that hold spending against income name this part of it.
 */
import { addDays } from "../dates.ts";
import type { AnalysisContext, AnalysisTx } from "./context.ts";
import { flowSpendOf } from "./counted.ts";
import { FINANCED_DAYS, FINANCED_MIN_DRAW_CENTS } from "../thresholds.ts";
import { largePurchases } from "./large.ts";

/** What a purchase cost in the end: money that came back for it was not paid by the lender, as the large purchases of a month leave it out. */
const costOf = (t: AnalysisTx): number => Math.max(0, flowSpendOf(t) - t.refunded);

const cache = new WeakMap<AnalysisContext, ReadonlyMap<string, number>>();

/** By the id of a large purchase, the cents of it a credit draw paid. A purchase no draw reaches is not in the map. */
export function financedPurchases(ctx: AnalysisContext): ReadonlyMap<string, number> {
  let found = cache.get(ctx);
  if (!found) {
    const large = largePurchases(ctx);
    const purchases = ctx.txs.filter((t) => large.has(t.id) && costOf(t) > 0).sort((a, b) => costOf(b) - costOf(a) || a.id.localeCompare(b.id));
    const draws = ctx.txs.filter((t) => t.flows.borrowed >= FINANCED_MIN_DRAW_CENTS).sort((a, b) => a.bookingDate.localeCompare(b.bookingDate) || a.id.localeCompare(b.id));
    const paid = new Map<string, number>();
    for (const draw of draws) {
      const until = addDays(draw.bookingDate, FINANCED_DAYS);
      let left = draw.flows.borrowed;
      for (const p of purchases) {
        if (left <= 0) break;
        if (p.bookingDate < draw.bookingDate || p.bookingDate > until) continue;
        const cents = Math.min(left, costOf(p) - (paid.get(p.id) ?? 0));
        if (cents <= 0) continue;
        paid.set(p.id, (paid.get(p.id) ?? 0) + cents);
        left -= cents;
      }
    }
    cache.set(ctx, (found = paid));
  }
  return found;
}
