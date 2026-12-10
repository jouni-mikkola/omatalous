/**
 * What the visits of a year add up to. Decision: when and where the household shops, as counts the visits give
 * exactly, so a week or a month can be seen at a glance.
 */
import { addDays, daysBetween, weekdayOf } from "../dates.ts";
import type { IsoDate } from "../types.ts";
import { inYear, type Visit } from "./types.ts";

/** The visits of a year in time order. */
export const visitsInYear = (visits: readonly Visit[], year: number): Visit[] =>
  visits.filter((v) => inYear(v.day, year)).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

export interface VisitChains {
  total: number;
  /** Most visits first, equal counts by chain name. */
  byChain: { chain: string; count: number }[];
  /** One entry per visit in time order, for one dot each. */
  dots: { day: IsoDate; time: string; chain: string }[];
}

/** Null when the year has no visit. */
export function visitChains(visits: readonly Visit[], year: number): VisitChains | null {
  const mine = visitsInYear(visits, year);
  if (mine.length === 0) return null;
  const counts = new Map<string, number>();
  for (const v of mine) counts.set(v.chain, (counts.get(v.chain) ?? 0) + 1);
  const byChain = [...counts].map(([chain, count]) => ({ chain, count })).sort((a, b) => b.count - a.count || (a.chain < b.chain ? -1 : 1));
  return { total: mine.length, byChain, dots: mine.map((v) => ({ day: v.day, time: v.time, chain: v.chain })) };
}

export interface VisitHeat {
  /** grid[weekday][hour], Monday = 0. */
  grid: number[][];
  /** The cell with most visits; the earliest weekday and hour when cells tie. */
  top: { weekday: number; hour: number; count: number };
}

export function visitHeat(visits: readonly Visit[], year: number): VisitHeat | null {
  const mine = visitsInYear(visits, year);
  if (mine.length === 0) return null;
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const v of mine) grid[weekdayOf(v.day)]![Number(v.time.slice(0, 2))]!++;
  let top = { weekday: 0, hour: 0, count: -1 };
  grid.forEach((row, weekday) => row.forEach((count, hour) => {
    if (count > top.count) top = { weekday, hour, count };
  }));
  return { grid, top };
}

export interface VisitMonths {
  /** Index 0 is January. */
  months: { count: number; cents: number }[];
  /** The visits of the same month a year earlier, null for a month the sources did not cover. */
  previous: (number | null)[];
  /** The month with most visits; the earliest when months tie. */
  topMonth: number;
}

/** `coveredFrom` is the first day from which every linked source has receipts; earlier months have no `previous`. */
export function visitMonths(visits: readonly Visit[], year: number, coveredFrom?: IsoDate): VisitMonths | null {
  const mine = visitsInYear(visits, year);
  if (mine.length === 0) return null;
  const months = Array.from({ length: 12 }, () => ({ count: 0, cents: 0 }));
  for (const v of mine) {
    const m = months[Number(v.day.slice(5, 7)) - 1]!;
    m.count++;
    m.cents += v.cents;
  }
  const before = Array.from({ length: 12 }, () => 0);
  for (const v of visits) if (inYear(v.day, year - 1)) before[Number(v.day.slice(5, 7)) - 1]!++;
  const previous = before.map((count, i) => {
    const first = `${year - 1}-${String(i + 1).padStart(2, "0")}-01`;
    return coveredFrom !== undefined && first >= coveredFrom ? count : null;
  });
  const topMonth = months.reduce((best, m, i) => (m.count > months[best]!.count ? i : best), 0);
  return { months, previous, topMonth };
}

export interface DayRun {
  days: number;
  from: IsoDate;
  to: IsoDate;
}

/** The longest run of consecutive days in a sorted list of distinct days; null when the list is empty. */
export function longestRun(days: readonly IsoDate[]): DayRun | null {
  let best: DayRun | null = null;
  let start = 0;
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && daysBetween(days[i - 1]!, days[i]!) !== 1) start = i;
    const length = i - start + 1;
    if (best === null || length > best.days) best = { days: length, from: days[start]!, to: days[i]! };
  }
  return best;
}

/** The longest stretch of days without a visit between two visit days of a sorted list; null when there is none. */
export function longestGap(days: readonly IsoDate[]): DayRun | null {
  let best: DayRun | null = null;
  for (let i = 1; i < days.length; i++) {
    const length = daysBetween(days[i - 1]!, days[i]!) - 1;
    if (length > 0 && (best === null || length > best.days)) best = { days: length, from: addDays(days[i - 1]!, 1), to: addDays(days[i]!, -1) };
  }
  return best;
}

export interface VisitDays {
  /** The days with a visit, in order. */
  days: IsoDate[];
  count: number;
  /** The days from 1 January to `through`, both included. */
  rangeDays: number;
  longestStreak: DayRun;
}

/** `through` is the last day the sources cover (the last visit day when left out, 31 December for a past year). */
export function visitDays(visits: readonly Visit[], year: number, through?: IsoDate): VisitDays | null {
  const mine = visitsInYear(visits, year);
  if (mine.length === 0) return null;
  const days = [...new Set(mine.map((v) => v.day))];
  const end = through ?? days[days.length - 1]!;
  return { days, count: days.length, rangeDays: daysBetween(`${year}-01-01`, end) + 1, longestStreak: longestRun(days)! };
}
