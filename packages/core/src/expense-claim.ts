/**
 * A cost claim an employer pays back: a travel claim or an expense report, paid apart from the pay or in the payroll
 * batch. The payment's text names it, and often the days of the trip ("MATKALASKU2025-07-12-2025-07-26", "Matkalasku
 * 12.-26.7.2025"). The claim is money the household spent for the employer coming back: no pay and no earned income.
 * The words that name a claim are `EXPENSE_CLAIM_WORDS` of wording.ts; this reads the days.
 *
 * Decision: is this money in pay, or the employer paying back what a trip cost?
 */
import { isRealDay } from "./analysis/statement-explain.ts";
import { dayNumber } from "./dates.ts";
import type { IsoDate } from "./types.ts";

/** The days a claim is for. */
export interface ClaimPeriod {
  from: IsoDate;
  to: IsoDate;
}

/** A claim covers a trip or a few months of costs: a longer span is two dates that are no period. */
const MAX_DAYS = 366;
const pad = (n: string): string => n.padStart(2, "0");
const DASH = String.raw`\s*[-–—]\s*`;
// 2025-07-12-2025-07-26, also with a slash or a space between
const ISO_PAIR = new RegExp(String.raw`(?<!\d)(\d{4})-(\d{2})-(\d{2})(?:${DASH}|\s*/\s*|\s+)(\d{4})-(\d{2})-(\d{2})(?!\d)`);
// 12.7.2025-26.7.2025, 12.7.-26.7.2025 and 12.-26.7.2025: the end tells what the start leaves out
const FI_PAIR = new RegExp(String.raw`(?<![\d.])(\d{1,2})\.(?:(\d{1,2})\.(\d{4})?)?${DASH}(\d{1,2})\.(\d{1,2})\.(\d{4})(?!\d)`);

function period(from: string, to: string): ClaimPeriod | null {
  if (!isRealDay(from) || !isRealDay(to) || from > to || dayNumber(to) - dayNumber(from) > MAX_DAYS) return null;
  return { from, to };
}

/** The days a claim's text names, null when it names no pair of real days in order. Read from the text as the bank gave it. */
export function claimPeriod(text: string | null | undefined): ClaimPeriod | null {
  if (!text) return null;
  const iso = ISO_PAIR.exec(text);
  if (iso) return period(`${iso[1]}-${iso[2]}-${iso[3]}`, `${iso[4]}-${iso[5]}-${iso[6]}`);
  const fi = FI_PAIR.exec(text);
  if (!fi) return null;
  const [, d1, m1, y1, d2, m2, y2] = fi as unknown as [string, string, string | undefined, string | undefined, string, string, string];
  const to = `${y2}-${pad(m2)}-${pad(d2)}`;
  const month = pad(m1 ?? m2);
  // a start with no year is in the end's year, or the one before when the trip crosses the new year
  const from = y1 ? `${y1}-${month}-${pad(d1)}` : `${y2}-${month}-${pad(d1)}` <= to ? `${y2}-${month}-${pad(d1)}` : `${Number(y2) - 1}-${month}-${pad(d1)}`;
  return period(from, to);
}
