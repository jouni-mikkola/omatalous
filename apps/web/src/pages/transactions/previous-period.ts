import { addDays, addMonths, daysBetween, monthEnd } from "@banking/core";
import type { Period } from "./DateRange.tsx";

/**
 * The period the strip's chips set the figures against. A period inside one month, from its first day, is set against the
 * same days of the month before (the whole month before, when it is a whole month); any other period against the days of
 * equal length just before it. The whole history has none.
 */
export function previousPeriod(p: Period): Period | null {
  if (!p.from || !p.to) return null;
  const month = p.from.slice(0, 7);
  if (p.from === `${month}-01` && p.to.slice(0, 7) === month) {
    const before = addMonths(month, -1);
    const end = monthEnd(before);
    const day = p.to.slice(8);
    return { from: `${before}-01`, to: p.to === monthEnd(month) || day > end.slice(8) ? end : `${before}-${day}` };
  }
  return { from: addDays(p.from, -(daysBetween(p.from, p.to) + 1)), to: addDays(p.from, -1) };
}
