/**
 * The day an e-invoice reached the bank, read from the row the bank wrote when it was paid.
 *
 * Decision: a bill is due when its term of payment ends, not on the day the household happened to pay it. The bank
 * prints its archive id of the invoice in the row's text after the reference number
 * ("6140286636656195 202604082588971E0330"): the day the invoice came, then letters and digits of the bank's own. A bill usually has 14 days from that day (`TERM_DAYS`).
 * Only a row with such an id tells the day; a direct debit, a card charge and a transfer typed by hand tell none.
 */
import { addDays, daysBetween } from "./dates.ts";
import type { IsoDate } from "./types.ts";

/** The usual term of payment of an invoice, in days from the day it reached the bank. */
export const TERM_DAYS = 14;
/** An invoice paid later than this after it came is no reading of the id: the digits are something else. */
const MAX_WAIT_DAYS = 60;

/** An archive id that stands alone: a day (year, month, day) and ten to twelve letters and digits of the bank's. */
const ARCHIVE_ID = /(?<![A-Z0-9])(20\d{2})(\d{2})(\d{2})[A-Z0-9]{10,12}(?![A-Z0-9])/g;

/** The day the invoice of a row reached the bank, or null: a real day, on or at most `MAX_WAIT_DAYS` before the day the row was booked. */
export function invoiceDayOf(description: string | null | undefined, bookingDate: IsoDate): IsoDate | null {
  for (const m of (description ?? "").matchAll(ARCHIVE_ID)) {
    const day = `${m[1]}-${m[2]}-${m[3]}`;
    const date = new Date(`${day}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== day) continue;
    const waited = daysBetween(day, bookingDate);
    if (waited >= 0 && waited <= MAX_WAIT_DAYS) return day;
  }
  return null;
}

/** The last day the invoice that came on `arrived` can wait to. */
export const dueBy = (arrived: IsoDate): IsoDate => addDays(arrived, TERM_DAYS);
