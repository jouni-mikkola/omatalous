import type { AnalysisContext, AnalysisTx } from "../analysis/context.ts";
import { monthKnown } from "../analysis/coverage.ts";
import type { DateRange } from "../analysis/period.ts";
import { themeWindow } from "../analysis/theme-window.ts";
import { cardsJoinedOnly, isCompleteMonth } from "../analysis/usual.ts";
import { fromMonthIndex, monthEnd, monthIndex } from "../dates.ts";
import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { BY_CATEGORY, fuelPurchases, themeName, themeOf, THEMES } from "../themes.ts";

/**
 * Month indexes covered by a range, capped to the latest `max` months. With a context, the months before the history
 * starts are left out (Viime vuosi of a history from September has four months, not eight empty ones before them); the
 * last month stays, so a range wholly before the history still has one.
 */
export function rangeMonthIndexes(range: DateRange, max = 24, ctx?: Pick<AnalysisContext, "dataFrom">): number[] {
  const end = monthIndex(range.to);
  const first = ctx?.dataFrom ? monthIndex(ctx.dataFrom) : -Infinity;
  const start = Math.min(end, Math.max(monthIndex(range.from), end - max + 1, first));
  const out: number[] = [];
  for (let i = start; i <= end; i++) out.push(i);
  return out;
}

export const monthLabels = (indexes: readonly number[]) => indexes.map(fromMonthIndex);

/**
 * Which of `months` (`YYYY-MM`) the household's data reaches into (`monthKnown`). A month before the accounts the
 * household lives on were connected is unknown: its cell is null (`whereKnown`), never 0, and it is in no average. The
 * sums of a range, type, payer or category still add every row, so the money of an unknown month is not lost. The
 * monthly series of the spending, income, balance, category, month-by-category and cash flow reports start here, so a new
 * series inherits the rule.
 */
export const knownMonths = (ctx: AnalysisContext, months: readonly string[]): boolean[] => months.map((m) => monthKnown(ctx, m));

/** `values` with null in each unknown month (`knownMonths`). */
export const whereKnown = (values: readonly number[], known: readonly boolean[]): (number | null)[] => values.map((v, i) => (known[i] ? v : null));

type MonthContext = AnalysisContext;

/**
 * The one window of Raportit's spending figures: the complete months of the range (`fullMonths`), so Menot kategorioittain,
 * the categories' cards and shares, Rahan lähteet ja käyttö and the tiles of Tulot ja menot count the same months. The
 * months left out (not ended, or not whole in the data) are named, never dropped silently. A range with no complete
 * month has no monthly figure to give, so nothing is left out of it (`fallback`).
 */
export interface ReportWindow {
  /** The complete months, oldest first (`YYYY-MM`); empty in a `fallback` window. */
  months: string[];
  /** The range has no complete month: every row of it counts, as the running month so far. */
  fallback: boolean;
  /** The months of the range left out, oldest first; `running` is the month that has not ended. Empty in a `fallback` window. */
  left: { month: string; running: boolean }[];
  /** Whether a row of the month with this index counts. */
  has: (month: number) => boolean;
}

export function reportWindow(ctx: MonthContext, range: DateRange): ReportWindow {
  const indexes = rangeMonthIndexes(range, 1200, ctx);
  const complete = fullMonths(ctx, range, indexes);
  if (complete.length === 0) return { months: [], fallback: true, left: [], has: () => true };
  const kept = new Set(complete);
  const left = indexes.filter((m) => !kept.has(m)).map((m) => ({ month: fromMonthIndex(m), running: monthEnd(fromMonthIndex(m)) >= ctx.today }));
  return { months: complete.map(fromMonthIndex), fallback: false, left, has: (m) => kept.has(m) };
}

/**
 * The months a monthly average should divide by: those the range covers
 * from the 1st to the last day and that are complete (`isCompleteMonth`).
 * Early in a month, the current month would otherwise pull every average
 * down, and so would months before the first transaction. With none, there is
 * no average: a running month's spending so far is not a monthly figure.
 * With `accounts`, the months those accounts cover: a category's average runs
 * from the first month its own accounts were in the data, so a card linked
 * late gives its categories fewer months and leaves the others whole.
 */
export function fullMonths(ctx: MonthContext, range: DateRange, months: readonly number[], accounts?: ReadonlySet<string>): number[] {
  return months.filter((m) => {
    const label = fromMonthIndex(m);
    const start = `${label}-01`;
    const end = monthEnd(label);
    // a month a credit card joined in is whole for the household: the bills before the card's rows and its rows after hold the money
    return start >= range.from && end <= range.to && (isCompleteMonth(ctx, label, accounts) || (!accounts && cardsJoinedOnly(ctx, label)));
  });
}

type Cars = Parameters<typeof themeOf>[2];

/** The categories Auto holds whole when the household has a car; it takes rows of no other category on a page. */
const CAR_CATEGORIES: ReadonlySet<string> = new Set(["car", "leasing", "vehicle_purchase"]);
const NAMED: ReadonlyMap<string, (typeof THEMES)[number]> = new Map(THEMES.map((theme) => [theme.id, theme]));

/** The cars that place a range's rows: the theme window's, else the fuel of the range's spending `rows`, as the themes report does. */
export function carsOf(ctx: AnalysisContext, rows: readonly AnalysisTx[]): Cars {
  return themeWindow(ctx)?.cars ?? { answer: null, purchases: fuelPurchases(rows) };
}

/** A row's group and its category row in a group. */
interface Place {
  theme: string;
  /** `theme/category`: a category the car takes some rows of is a row in Auto and a row in its own group. */
  key: string;
}

/**
 * The group of a row in Kategoriat and in the category rows of Menot kuukausittain: the theme `themeOf` gives it, the
 * one placement the themes of Menot kuukausittain and the themes report read too, so a group and its theme are one sum
 * (ADR 0004). With a car, Auto holds the car's insurance and tax, and those categories have a row in Auto
 * beside their row in their own group.
 */
export function placeOf(ctx: AnalysisContext, t: AnalysisTx, cars: Cars): Place {
  const { theme } = themeOf(ctx, t, cars);
  return { theme, key: `${theme}/${t.category}` };
}

/** The name of a category row: a category outside its own group (the car's insurance in Auto) names the group it is in. */
export function placeLabel(theme: string, category: string, label: string, lang: Language = DEFAULT_LANGUAGE): string {
  const home = BY_CATEGORY.get(category)?.theme ?? "other";
  return theme === home || CAR_CATEGORIES.has(category) ? label : `${label} (${themeHeading(theme, lang)})`;
}

/** A theme's heading: the group a page shows. */
export const themeHeading = (theme: string, lang: Language = DEFAULT_LANGUAGE): string => {
  const found = NAMED.get(theme);
  return found ? themeName(found, lang) : theme;
};
