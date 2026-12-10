/**
 * The histogram of a filtered list of rows: what its days add up to, in bins a small chart can draw. Decision: which
 * days or weeks of the period took the money, so the household knows where in the list to look.
 */
import { addDays, dayNumber, daysBetween, daysInMonth, fromDayNumber } from "./dates.ts";
import type { IsoDate } from "./types.ts";

interface DayMoney {
  date: IsoDate;
  /** The rows of the day, whatever they move. */
  count: number;
  /** The rows that spend money and the rows that bring it in: the counts the chart's two views name. */
  outCount: number;
  inCount: number;
  /** Positive cents, own transfers left out. */
  inCents: number;
  outCents: number;
}

type BinUnit = "day" | "week" | "month";

interface MoneyBin {
  /** The first day of the bin; a week starts on Monday, a month on its first. */
  start: IsoDate;
  count: number;
  outCount: number;
  inCount: number;
  inCents: number;
  outCents: number;
}

/** At most this many bins: a day per bin up to three months, then weeks up to two years, then months. */
const DAY_BINS = 92;
const WEEK_BINS = 106;

const weekday = (d: IsoDate): number => (new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7;
const binStart = (d: IsoDate, unit: BinUnit): IsoDate => (unit === "day" ? d : unit === "week" ? addDays(d, -weekday(d)) : `${d.slice(0, 7)}-01`);
const monthIndex = (d: IsoDate): number => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
const monthStart = (i: number): IsoDate => `${String(Math.floor(i / 12)).padStart(4, "0")}-${String((i % 12) + 1).padStart(2, "0")}-01`;

/**
 * The first day of every bin from `from` to `to`. The loops count days and months as numbers: on strings "10000-01-01"
 * sorts before "9999-12-31", and a loop on string order never ended.
 */
function binStarts(from: IsoDate, to: IsoDate, unit: BinUnit): IsoDate[] {
  const out: IsoDate[] = [];
  if (unit === "month") {
    for (let i = monthIndex(from), last = monthIndex(to); i <= last; i++) out.push(monthStart(i));
    return out;
  }
  const step = unit === "week" ? 7 : 1;
  for (let n = dayNumber(binStart(from, unit)), last = dayNumber(to); n <= last; n += step) out.push(fromDayNumber(n));
  return out;
}

/**
 * Every bin from `from` to `to` (both included), empty ones too, so the chart's time axis has no gaps. The bins add up
 * to the days given, to the cent. Days outside the span are left out.
 */
export function moneyBins(days: readonly DayMoney[], from: IsoDate, to: IsoDate): { unit: BinUnit; bins: MoneyBin[] } {
  if (to < from) return { unit: "day", bins: [] };
  const span = daysBetween(from, to) + 1;
  const unit: BinUnit = span <= DAY_BINS ? "day" : span <= WEEK_BINS * 7 ? "week" : "month";
  const bins = new Map<IsoDate, MoneyBin>();
  for (const d of binStarts(from, to, unit)) bins.set(d, { start: d, count: 0, outCount: 0, inCount: 0, inCents: 0, outCents: 0 });
  for (const day of days) {
    if (day.date < from || day.date > to) continue;
    const bin = bins.get(binStart(day.date, unit))!;
    bin.count += day.count;
    bin.outCount += day.outCount;
    bin.inCount += day.inCount;
    bin.inCents += day.inCents;
    bin.outCents += day.outCents;
  }
  return { unit, bins: [...bins.values()] };
}

/**
 * Money out of one calendar month as a running sum, one figure per day from the 1st to `through` (the whole month when
 * that day is not in the month). Null when no row falls in the month, so a month without rows draws no line. Decision:
 * is this month's spending ahead of or behind the months it is set against, on the same day.
 */
export function cumulativeOut(days: readonly Pick<DayMoney, "date" | "count" | "outCents">[], month: string, through: IsoDate): number[] | null {
  const inMonth = days.filter((d) => d.date.slice(0, 7) === month);
  if (!inMonth.some((d) => d.count > 0)) return null;
  const length = through.slice(0, 7) === month ? Number(through.slice(8, 10)) : daysInMonth(month);
  const byDay = new Map(inMonth.map((d) => [Number(d.date.slice(8, 10)), d.outCents]));
  let sum = 0;
  return Array.from({ length }, (_, i) => (sum += byDay.get(i + 1) ?? 0));
}

/** A calendar is drawn for a span that is too long for a bar a day (over three months) and fits fifty-three weeks. */
export const calendarFits = (from: IsoDate, to: IsoDate): boolean => {
  const span = daysBetween(from, to) + 1;
  return span > DAY_BINS && span <= 53 * 7;
};

/** A day of a calendar: its money out and the tint step (1 to 4) it is drawn in. */
export interface CalendarDay {
  date: IsoDate;
  cents: number;
  level: 1 | 2 | 3 | 4;
}

/**
 * The days that spent money, each with its tint step: the quarter of those days it falls in by size (the smallest
 * quarter is 1), so one great day does not turn the others pale. Days of 0 or less are left out. Decision: which days of
 * the year the money went on.
 */
export function calendarDays(days: readonly { date: IsoDate; cents: number }[]): CalendarDay[] {
  const spent = days.filter((d) => d.cents > 0).sort((a, b) => a.cents - b.cents);
  // equal sums take the step of the first of them
  const first = new Map<number, number>();
  spent.forEach((d, i) => first.has(d.cents) || first.set(d.cents, i));
  return spent
    .map((d) => ({ date: d.date, cents: d.cents, level: (Math.floor((4 * first.get(d.cents)!) / spent.length) + 1) as CalendarDay["level"] }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** One calendar month of a payee: its rows, the money out and the mean purchase (null for a month with none). */
interface MerchantMonth {
  month: string;
  count: number;
  outCents: number;
  meanCents: number | null;
}

const mean = (cents: number, count: number): number | null => (count ? Math.round(cents / count) : null);

/**
 * The twelve months of a payee up to the month of its newest row, oldest first, and what they add up to: the row drill
 * of Tapahtumat. Decision: is this payee a habit, and is this row like its others. `outByMonth` and `countByMonth`
 * leave own transfers out.
 */
export function merchantMonths(outByMonth: Readonly<Record<string, number>>, countByMonth: Readonly<Record<string, number>>, lastDate: IsoDate): { months: MerchantMonth[]; year: Omit<MerchantMonth, "month"> } {
  let y = Number(lastDate.slice(0, 4));
  let m = Number(lastDate.slice(5, 7));
  const months: MerchantMonth[] = [];
  for (let i = 0; i < 12; i++) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    const count = countByMonth[month] ?? 0;
    const outCents = outByMonth[month] ?? 0;
    months.unshift({ month, count, outCents, meanCents: mean(outCents, count) });
    if (--m === 0) [y, m] = [y - 1, 12];
  }
  let count = 0;
  let outCents = 0;
  for (const x of months) {
    count += x.count;
    outCents += x.outCents;
  }
  return { months, year: { count, outCents, meanCents: mean(outCents, count) } };
}

/**
 * The short mark of an account on a row: the last four of its card mask or IBAN as the bank sent them, null when it
 * sent fewer than four. The web shows "•• 4242" and never parses an IBAN itself.
 */
export function accountDigits(a: { cardMask?: string | null; iban?: string | null }): string | null {
  const s = (a.cardMask || a.iban || "").replace(/[^0-9A-Za-z]/g, "");
  return s.length >= 4 ? s.slice(-4) : null;
}
