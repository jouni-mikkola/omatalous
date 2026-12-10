import type { IsoDate } from "./types.ts";

/*
 * Dates are ISO strings ("2026-10-09") everywhere: they sort correctly as
 * strings and survive JSON and SQL unchanged. Arithmetic goes through a day
 * number (days since 1970-01-01, UTC) parsed by hand, which is much cheaper
 * than constructing Date objects from strings in hot loops.
 */

const DAY_MS = 86_400_000;

/** "2026-10-09" → days since the Unix epoch. */
export function dayNumber(s: IsoDate): number {
  const y = (s.charCodeAt(0) - 48) * 1000 + (s.charCodeAt(1) - 48) * 100 + (s.charCodeAt(2) - 48) * 10 + (s.charCodeAt(3) - 48);
  const m = (s.charCodeAt(5) - 48) * 10 + (s.charCodeAt(6) - 48);
  const d = (s.charCodeAt(8) - 48) * 10 + (s.charCodeAt(9) - 48);
  return Date.UTC(y, m - 1, d) / DAY_MS;
}

/** The inverse of `dayNumber` by integer arithmetic (proleptic Gregorian calendar), for years 0000 to 9999. */
export function fromDayNumber(n: number): IsoDate {
  if (!Number.isFinite(n)) throw new RangeError("Invalid day number");
  const z = Math.floor(n) + 719_468;
  const era = Math.floor(z / 146_097);
  const dayOfEra = z - era * 146_097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) + Math.floor(dayOfEra / 36_524) - Math.floor(dayOfEra / 146_096)) / 365);
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const mp = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
  return `${String(year).padStart(4, "0")}-${month < 10 ? "0" : ""}${month}-${day < 10 ? "0" : ""}${day}`;
}

export function addDays(s: IsoDate, days: number): IsoDate {
  return fromDayNumber(dayNumber(s) + days);
}

export function daysBetween(a: IsoDate, b: IsoDate): number {
  return dayNumber(b) - dayNumber(a);
}

/** "2026-03" */
export function monthOf(s: IsoDate): string {
  return s.slice(0, 7);
}

/** Months since year 0, for cheap month arithmetic and array indexing. */
export function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
}

export function fromMonthIndex(i: number): string {
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
}

export function addMonths(month: string, n: number): string {
  return fromMonthIndex(monthIndex(month) + n);
}

/** Inclusive list of months, e.g. ("2026-01", "2026-03") → 3 months. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let i = monthIndex(from), end = monthIndex(to); i <= end; i++) out.push(fromMonthIndex(i));
  return out;
}

export function daysInMonth(month: string): number {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

/** Day `day` of `month`, clamped to the month's length: ("2026-02", 31) → "2026-02-28". */
export function dateIn(month: string, day: number): IsoDate {
  return `${month}-${String(Math.min(day, daysInMonth(month))).padStart(2, "0")}`;
}

/** The last day of the month: "2026-02" → "2026-02-28". */
export const monthEnd = (month: string): IsoDate => dateIn(month, 31);

/** The same day `n` months later, clamped to the month's length (31.1. + 1 is 28.2., 29.2. − 12 is 28.2.). */
export function addMonthsToDate(date: IsoDate, n: number): IsoDate {
  return dateIn(addMonths(monthOf(date), n), Number(date.slice(8, 10)));
}

/** The mean month in days: a span of days as months. The one copy of this number. */
export const DAYS_PER_MONTH = 30.44;

/** The months from one day to another, a part month by its days. The same day of two months is whole months apart. */
export const monthsBetween = (from: IsoDate, to: IsoDate): number =>
  monthIndex(monthOf(to)) - monthIndex(monthOf(from)) + (Number(to.slice(8)) - Number(from.slice(8))) / DAYS_PER_MONTH;

/** 0 = Monday … 6 = Sunday (1970-01-01 was a Thursday). */
export function weekdayOf(s: IsoDate): number {
  return (((dayNumber(s) + 3) % 7) + 7) % 7;
}
