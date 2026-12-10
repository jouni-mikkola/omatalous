// No section of Raportit compares years any more; add-on modules still import these through the host (apiVersion 1 keeps every export).
import type { DateRange } from "./analysis/period.ts";
import { DEFAULT_LANGUAGE, type Language } from "./locale.ts";
import { messageIn } from "./messages.ts";

interface YearComparisonFacts {
  comparable: boolean;
  comparableMonths: number;
  dataFrom: string | null;
  shortHistory: boolean;
  leftOutAccounts: boolean;
}

/**
 * The line under a year comparison: the months it rests on, and that accounts were left out; or why there is none yet.
 * null when there is nothing to say (no rows at all).
 */
export function yearComparisonNote(r: YearComparisonFacts, lang: Language = DEFAULT_LANGUAGE): string | null {
  if (!r.comparable) {
    if (r.dataFrom === null) return null;
    return r.shortHistory ? messageIn(lang, "rep.yoy_short", { from: `${Number(r.dataFrom.slice(5, 7))}/${r.dataFrom.slice(0, 4)}` }) : messageIn(lang, "rep.yoy_few");
  }
  const months = r.comparableMonths === 1 ? messageIn(lang, "rep.yoy_compared_one") : messageIn(lang, "rep.yoy_compared_many", { count: r.comparableMonths });
  return r.leftOutAccounts ? `${months} ${messageIn(lang, "rep.yoy_left_out")}` : months;
}

/**
 * The years a year comparison can be picked for, newest first: each has the year before it in the data, so the
 * first year of the history is not one of them. Empty without rows.
 */
export function comparisonYears(dataFrom: string | null, today: string): number[] {
  if (dataFrom === null) return [];
  const first = Number(dataFrom.slice(0, 4)) + 1;
  const years: number[] = [];
  for (let y = Number(today.slice(0, 4)); y >= first; y--) years.push(y);
  return years;
}

/** The range of a picked year: the whole of an earlier year, the running year up to today. */
export function comparisonYearRange(year: number, today: string): DateRange {
  const to = `${year}-12-31`;
  return { from: `${year}-01-01`, to: to < today ? to : today };
}
