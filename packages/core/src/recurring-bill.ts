/** Whether charges of a varying amount are a bill: the evidence the detection of recurring.ts asks for. */
import { daysBetween } from "./dates.ts";
import type { CadenceDef } from "./recurring-cadence.ts";
import { fitCadence } from "./recurring-cadence.ts";
import { isFixedAmount } from "./recurring-cost.ts";
import type { Occurrence } from "./recurring-occurrence.ts";

/** Shops and restaurants are visited, not billed: varying amounts there are purchases, even monthly ones. */
const SHOPPING_CATEGORIES = new Set([
  "groceries", "restaurants", "food_delivery", "alcohol", "shopping", "home", "entertainment", "travel", "personal_care", "gifts_donations", "gambling",
]);
const MIN_BILL_CHARGES = 4;
/** Electricity, water and heat are billed by the supplier on a schedule: three months in a row are evidence enough. */
const MIN_UTILITY_CHARGES = 3;
/** Shops plus garages and clinics: paid per visit, so two equal charges are weak evidence of a schedule. */
const VISITED_CATEGORIES = new Set([...SHOPPING_CATEGORIES, "car", "health"]);
/** How far back the recent charges of a payee reach when its whole history fits no cadence (`recentBill`). */
const RECENT_BILL_DAYS = 270;

/**
 * A varying amount on a monthly or slower cadence is a bill only with some
 * evidence: three shop visits a month apart happen by chance.
 */
export function isBill(occ: readonly Occurrence[], fit: { cadence: CadenceDef }, category: string, direction: "in" | "out"): boolean {
  // two repairs at a garage half a year apart can cost the same by chance: a third charge decides
  if (direction === "out" && occ.length < 3 && fit.cadence.days >= 180 && VISITED_CATEGORIES.has(category)) return false;
  // a varying amount is a bill only while it keeps coming: after a long silence a single purchase is not the next bill
  if (direction === "out" && fit.cadence.days >= 20 && !isFixedAmount(occ) && occ.length >= 2) {
    const gap = daysBetween(occ[occ.length - 2]!.date, occ[occ.length - 1]!.date);
    if (gap > 2 * fit.cadence.days + 2 * fit.cadence.tolerance) return false;
  }
  if (direction === "in" || fit.cadence.days < 20 || isFixedAmount(occ)) return true;
  return occ.length >= (category === "utilities" ? MIN_UTILITY_CHARGES : MIN_BILL_CHARGES) && !SHOPPING_CATEGORIES.has(category);
}

/**
 * A payee whose whole history fits no cadence (a plan that changed, a few extra charges long ago) but whose latest months
 * are one bill of a varying amount: the cadence of those months. Null when the recent charges are of one price (the product
 * split finds those) or are no bill.
 */
export function recentBill(occ: readonly Occurrence[], category: string, today: string): { occ: Occurrence[]; fit: { cadence: CadenceDef; regularity: number } } | null {
  const recent = occ.filter((o) => daysBetween(o.date, today) <= RECENT_BILL_DAYS);
  if (recent.length === occ.length || isFixedAmount(recent)) return null;
  const fit = fitCadence(recent);
  return fit && fit.cadence.days >= 20 && isBill(recent, fit, category, "out") ? { occ: recent, fit } : null;
}
