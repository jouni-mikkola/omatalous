/**
 * The records of a year of visits. Decision: the extremes the household can recognise from its own year, each a
 * named day, visit or run, so none of them is an average.
 */
import type { IsoDate } from "../types.ts";
import { inYear, type Line, type Visit } from "./types.ts";
import { type DayRun, longestGap, longestRun, visitsInYear } from "./visits.ts";

type VisitFact = { day: IsoDate; time: string; store: string };

export interface Records {
  /** The visit with the highest total. */
  biggestVisit: VisitFact & { cents: number; items: number };
  /** The day with most visits; the earliest day when days tie. */
  busiestDay: { day: IsoDate; count: number };
  longestStreak: DayRun;
  /** The longest stretch without a visit between two visit days; null when no day was skipped. */
  longestGap: DayRun | null;
  /** The visit latest in the day, the one earliest in the day and the first visit of the year. */
  latest: VisitFact;
  earliest: VisitFact;
  first: VisitFact;
  /** The single discount line with the most cents off; null when the year has none. */
  biggestDiscount: { day: IsoDate; store: string; cents: number } | null;
}

const fact = (v: Visit): VisitFact => ({ day: v.day, time: v.time, store: v.store });

/** Null when the year has no visit. */
export function records(visits: readonly Visit[], lines: readonly Line[], year: number): Records | null {
  const mine = visitsInYear(visits, year);
  if (mine.length === 0) return null;
  const perDay = new Map<IsoDate, number>();
  let biggest = mine[0]!;
  let latest = mine[0]!;
  let earliest = mine[0]!;
  for (const v of mine) {
    perDay.set(v.day, (perDay.get(v.day) ?? 0) + 1);
    if (v.cents > biggest.cents) biggest = v;
    if (v.time > latest.time) latest = v;
    if (v.time < earliest.time) earliest = v;
  }
  const days = [...perDay.keys()];
  let busiest = { day: days[0]!, count: 0 };
  for (const [day, count] of perDay) if (count > busiest.count) busiest = { day, count };
  let discount: Line | null = null;
  for (const line of lines) {
    if (line.kind === "discount" && inYear(line.day, year) && (discount === null || line.cents < discount.cents)) discount = line;
  }
  return {
    biggestVisit: { ...fact(biggest), cents: biggest.cents, items: biggest.items },
    busiestDay: busiest,
    longestStreak: longestRun(days)!,
    longestGap: longestGap(days),
    latest: fact(latest),
    earliest: fact(earliest),
    first: fact(mine[0]!),
    biggestDiscount: discount === null ? null : { day: discount.day, store: discount.store, cents: -discount.cents },
  };
}
