/**
 * The figures of Yhteenveto that no other part of the dashboard gives: this month's income and its earned part,
 * the last twelve months of income and spending, and this month's categories against their usual month. Every other part reads a figure of `nyt`, `home`, `ahead` or `holdings` as it is.
 */
import { addMonths, monthEnd, monthIndex, monthOf } from "./dates.ts";
import { earnedIncome, monthIncome } from "./analysis/usual.ts";
import { type AnalysisContext, inDays } from "./analysis/context.ts";
import { financedPurchases } from "./analysis/financed.ts";
import { type DateRange, toDayRange } from "./analysis/period.ts";
import { DEFAULT_LANGUAGE, type Language } from "./locale.ts";
import { knownMonths } from "./reports/shared.ts";
import { type SpendingMonthsReport, spendingMonthsReport } from "./reports/spending-months.ts";

/** How many months the chart of Yhteenveto draws, the running one included. */
const OVERVIEW_MONTHS = 12;
/** How many categories Yhteenveto names; the rest are one sum. */
const OVERVIEW_CATEGORIES = 6;

interface OverviewMonth {
  month: string;
  /** All income (`monthIncome`, Tulot): in the running month the month table's figure. Null in a month the data does not reach (`knownMonths`), as the other two sums are. */
  incomeCents: number | null;
  /** The part of `incomeCents` that is no earned income (`earnedIncome` is pay and benefits: money from persons and refunds are the rest); null as `incomeCents` is. */
  otherIncomeCents: number | null;
  /**
   * Spending as the bridge counts it (`flowSpendOf`, the consumption and debt of the flows): in the running month Yhteenveto's
   * Menot. Income less this, less what went to savings, is Tulos. A debt paid from a savings account is not in it
   * (it is Säästöön), which Raportit's Menot kuukausittain counts as spending: `fromSavingsCents` is the difference.
   */
  spendCents: number | null;
  /** What the month's rows of Raportit's Menot kuukausittain hold beyond `spendCents`: debt paid from a savings account (`fromSavings` of `spendingMonthsReport`). */
  fromSavingsCents: number | null;
  /** `spendCents` and `fromSavingsCents` together: the month's column of Raportit's Menot kuukausittain, the one Menot of the reports. Null as `spendCents` is. */
  grossSpendCents: number | null;
  /** `grossSpendCents` without the large purchases of the month's columns (the groups' `large`): the column of Menot kuukausittain with "Ilman isoja hankintoja" on. Null as `grossSpendCents` is. */
  regularSpendCents: number | null;
  /** The large purchases (`largePurchases`) in `spendCents`: a car or a sofa, which the usual month leaves out. */
  largeCents: number;
  /** Credit drawn to the accounts in the month (the `borrowed` of the flows above zero): money in that is no income. */
  borrowedCents: number;
  /** What of `spendCents` a credit draw paid (`financedPurchases`): a car bought with a loan, which the month's income did not pay. */
  financedCents: number;
  /** `incomeCents` less `spendCents`; null when either is, as in a month the data does not reach. */
  netCents: number | null;
  /** `incomeCents` less `grossSpendCents`; null when either is. */
  grossNetCents: number | null;
  /** Ended, and the accounts were in the data from its 1st (`isCompleteMonth`). The running month never is. */
  complete: boolean;
  /** `spendCents` against `usualSpendCents`, both on the base of the bars; null in a month that is not complete or within the euro of the level. */
}

interface OverviewCategory {
  category: string;
  label: string;
  /** This month's spending in the category so far. */
  cents: number;
  /** The category's usual month (`typicalCents` of Menot kuukausittain over the months of the chart); null without one. */
  usualCents: number | null;
}

/** The complete months of `months` that have both sums, added up: the strip of Tulot ja menot says them once. */
interface OverviewCompleteTotals {
  /** How many months the sums cover. */
  months: number;
  incomeCents: number;
  /** `incomeCents` over `months`, in whole cents: the average the strip names beside the total, over the same months. */
  averageIncomeCents: number;
  spendCents: number;
  /** The same months' `grossSpendCents` added up, and `incomeCents` less it: the Menot and Erotus of Vuosi, equal to the total of Menot kategorioittain for these months. */
  grossSpendCents: number;
  grossNetCents: number;
  /** `spendCents` over `months`, in whole cents. */
  averageSpendCents: number;
  /** Erotus: `incomeCents` less `spendCents`. Money moved to savings is not taken off, so it is not Tulos. */
  netCents: number;
  /** `netCents` over `months`, in whole cents. */
  averageNetCents: number;
  /** The large purchases (`largePurchases`) in `spendCents`: a car is bought once, not every month. */
  largeCents: number;
  /** The same months' credit drawn, and what of `spendCents` it paid (`financedPurchases`): `netCents` is below zero by at least the second without the income having been short of it. */
  borrowedCents: number;
  financedCents: number;
  /** `grossNetCents` and `financedCents` together: Erotus of Vuosi without what a loan bought, which the income was never meant to pay. */
  ownNetCents: number;
  /**
   * The regular month's spending: the usual month's level (`usualSpendCents`, which one dear month does not drag), else `spendCents` less `largeCents` over `months`.
   * Both are means over the complete months, as `averageIncomeCents` is; only the large purchases are left out of the spending, so the regular month and the mean differ by them (and by the rounding of a cent).
   */
  averageRegularSpendCents: number;
  /** `averageIncomeCents` less `averageRegularSpendCents`: what a regular month leaves. */
  averageRegularNetCents: number;
}

/** What Tulot ja menot says of a window of months: the bars, the usual month, and the complete months' sums. Yhteenveto's overview holds the last twelve months of it, Raportit the period. */
interface CashflowMonths {
  /** The months of the window the history reaches (24 at most, as `spendingMonthsReport` has them), oldest first. */
  months: OverviewMonth[];
  /** The usual month's spending over the complete months of `months`, on the base of the bars (`typicalFlowCents` of Menot kuukausittain, without large purchases); null under three of them. */
  usualSpendCents: number | null;
  /** How many complete months `usualSpendCents` is the mean of, which the chart's key names. */
  usualMonths: number;
  /** The complete months' income and spending added up and their difference; null without a complete month that has both sums. */
  completeTotals: OverviewCompleteTotals | null;
}

/** `CashflowMonths` of Raportit's period with the trend of its spending. */
interface CashflowMonthsReport extends CashflowMonths {
  /** Null under `TREND_MIN_MONTHS` complete months. */
  trend: CashflowTrend | null;
}

export interface Overview extends CashflowMonths {
  /**
   * The running month's income so far (`monthIncome`, the month's Tulot of the income report) and the earned part of it
   * (`earnedIncome`, Ansiotulot). Tulot shows the first; the second is its sub-line when it differs. There is no usual
   * of the first: Tavalliset tulot is the mean of the second, so it stays on the income report.
   */
  income: { cents: number; earnedCents: number };
  /**
   * This month's largest `OVERVIEW_CATEGORIES` categories with spending above zero, largest first, and the rest as one
   * sum, as the categories of Raportit count them. `totalCents` is the running month's `spendCents`, Menot of Yhteenveto.
   * The categories also hold the debt paid from a savings account, which Menot leaves out (`fromSavingsCents`):
   * `rows` and `otherCents` add up to `totalCents` and `fromSavingsCents` together.
   */
  categories: { rows: OverviewCategory[]; otherCents: number; otherCount: number; totalCents: number; fromSavingsCents: number; usualMonths: number };
}

/** The complete months that have both sums, oldest first: the one set the complete months' totals and the trend read. */
function wholeMonthsOf(months: readonly OverviewMonth[]) {
  return months.flatMap((m) => (m.complete && m.incomeCents !== null && m.spendCents !== null ? [{ month: m.month, incomeCents: m.incomeCents, spendCents: m.spendCents, grossSpendCents: m.grossSpendCents ?? m.spendCents, largeCents: m.largeCents, borrowedCents: m.borrowedCents, financedCents: m.financedCents }] : []));
}

/** The last complete months the trend averages as the recent level. */
const TREND_RECENT_MONTHS = 3;
/** The most complete months the trend averages as the base. */
const TREND_BASE_MONTHS = 12;
/** Fewer complete months than this give no trend. */
const TREND_MIN_MONTHS = 6;

/** Spending of the last complete months against the complete months before and with them: the figures behind the line under the bars. */
interface CashflowTrend {
  /** The recent months, oldest first, which the line spans. */
  recentMonths: string[];
  recentAverageCents: number;
  /** How many complete months `baseAverageCents` is the mean of: the recent ones included, at most a year. */
  baseMonths: number;
  baseAverageCents: number;
  /** `recentAverageCents` less `baseAverageCents`: negative when spending is going down. */
  diffCents: number;
}

/** The trend of the complete months of `months`; null under `TREND_MIN_MONTHS` of them. */
function trendOf(months: readonly OverviewMonth[]): CashflowTrend | null {
  const whole = wholeMonthsOf(months).slice(-TREND_BASE_MONTHS);
  if (whole.length < TREND_MIN_MONTHS) return null;
  const recent = whole.slice(-TREND_RECENT_MONTHS);
  const mean = (rows: typeof whole) => Math.round(rows.reduce((sum, m) => sum + m.spendCents, 0) / rows.length);
  const recentAverageCents = mean(recent);
  const baseAverageCents = mean(whole);
  return { recentMonths: recent.map((m) => m.month), recentAverageCents, baseMonths: whole.length, baseAverageCents, diffCents: recentAverageCents - baseAverageCents };
}

function completeTotalsOf(months: readonly OverviewMonth[], usualSpendCents: number | null): OverviewCompleteTotals | null {
  const whole = wholeMonthsOf(months);
  if (whole.length === 0) return null;
  const incomeCents = whole.reduce((sum, m) => sum + m.incomeCents, 0);
  const spendCents = whole.reduce((sum, m) => sum + m.spendCents, 0);
  const largeCents = whole.reduce((sum, m) => sum + m.largeCents, 0);
  const grossSpendCents = whole.reduce((sum, m) => sum + m.grossSpendCents, 0);
  const averageIncomeCents = Math.round(incomeCents / whole.length);
  // the mean of every month is dragged by one dear month (a loan paid off, a car); the usual month is the level the months keep
  const averageRegularSpendCents = usualSpendCents ?? Math.round((spendCents - largeCents) / whole.length);
  return {
    months: whole.length,
    incomeCents,
    averageIncomeCents,
    spendCents,
    grossSpendCents,
    grossNetCents: incomeCents - grossSpendCents,
    averageSpendCents: Math.round(spendCents / whole.length),
    netCents: incomeCents - spendCents,
    averageNetCents: Math.round((incomeCents - spendCents) / whole.length),
    largeCents,
    borrowedCents: whole.reduce((sum, m) => sum + m.borrowedCents, 0),
    financedCents: whole.reduce((sum, m) => sum + m.financedCents, 0),
    ownNetCents: incomeCents - grossSpendCents + whole.reduce((sum, m) => sum + m.financedCents, 0),
    averageRegularSpendCents,
    averageRegularNetCents: averageIncomeCents - averageRegularSpendCents,
  };
}

/** The complete months of `spending` and the rows of exactly those months: the window the tiles of Tulot ja menot and the picture of sources and uses share. */
function completeMonthRows(ctx: AnalysisContext, spending: SpendingMonthsReport) {
  const months = spending.months.filter((_, i) => spending.complete[i]);
  const indexes = new Set(months.map(monthIndex));
  const rows = months.length === 0 ? [] : inDays(ctx, toDayRange({ from: `${months[0]}-01`, to: monthEnd(months.at(-1)!) })).filter((x) => indexes.has(x.month));
  // the months' Menot as Vuosi and Tulot ja menot add them, and the debt paid from savings inside them
  const spentCents = spending.totals.filter((_, i) => spending.complete[i]).map((cents) => cents ?? 0);
  const fromSavingsCents = spending.fromSavings.filter((_, i) => spending.complete[i]).map((cents) => cents ?? 0);
  return { months, rows, spentCents, fromSavingsCents };
}

/** `completeMonthRows` of the months of `range`. */
export function completeMonthRowsOf(ctx: AnalysisContext, range: DateRange, lang: Language = DEFAULT_LANGUAGE) {
  return completeMonthRows(ctx, spendingMonthsReport(ctx, range, lang));
}

/** The bars and sums of Tulot ja menot over the months `spending` covers: one definition for Yhteenveto's twelve months and Raportit's period. */
function cashflowOf(ctx: AnalysisContext, spending: SpendingMonthsReport): CashflowMonths {
  // the months' Menot are the bridge's spending, so a month's bars and Tulos add up; the report's sum is that and the debt paid from savings
  const spent = spending.totals.map((cents, i) => (cents === null ? null : cents - (spending.fromSavings[i] ?? 0)));
  const known = knownMonths(ctx, spending.months);
  // credit drawn and what it bought, by month: read from the rows, since the spending report holds neither
  const at = new Map(spending.months.map((m, i) => [monthIndex(m), i]));
  const borrowed = spending.months.map(() => 0);
  const financed = spending.months.map(() => 0);
  const paid = financedPurchases(ctx);
  for (const t of spending.months.length === 0 ? [] : inDays(ctx, toDayRange({ from: `${spending.months[0]}-01`, to: monthEnd(spending.months.at(-1)!) }))) {
    const i = at.get(t.month);
    if (i === undefined) continue;
    borrowed[i]! += Math.max(0, t.flows.borrowed);
    financed[i]! += paid.get(t.id) ?? 0;
  }
  const months: OverviewMonth[] = spending.months.map((m, i) => {
    const incomeCents = known[i] ? monthIncome(ctx, m) : null;
    const spendCents = spent[i] ?? null;
    const gross = spending.totals[i] ?? null;
    return { month: m, incomeCents, otherIncomeCents: known[i] ? monthIncome(ctx, m) - earnedIncome(ctx, m) : null, regularSpendCents: gross === null ? null : gross - spending.groups.reduce((s, g) => s + (g.large[i] ?? 0), 0), spendCents, fromSavingsCents: spending.fromSavings[i] ?? null, grossSpendCents: spending.totals[i] ?? null, largeCents: spending.largeFlow[i] ?? 0, borrowedCents: borrowed[i]!, financedCents: financed[i]!, netCents: incomeCents !== null && spendCents !== null ? incomeCents - spendCents : null, grossNetCents: incomeCents !== null && spending.totals[i] != null ? incomeCents - spending.totals[i]! : null, complete: spending.complete[i]! };
  });
  return {
    months,
    usualSpendCents: spending.typicalFlowCents,
    usualMonths: spending.typicalMonths,
    completeTotals: completeTotalsOf(months, spending.typicalFlowCents),
  };
}

/** Tulot ja menot of Raportit for the period: `cashflowOf` over the months of `range`. */
export function cashflowMonthsReport(ctx: AnalysisContext, range: DateRange, lang: Language = DEFAULT_LANGUAGE): CashflowMonthsReport {
  const cashflow = cashflowOf(ctx, spendingMonthsReport(ctx, range, lang));
  return { ...cashflow, trend: trendOf(cashflow.months) };
}

/**
 * The twelve months that end with the page's period, or with the month before the running one when the period runs on:
 * Yhteenveto's usual month and the complete months' sums are worked out over them. They are the months Raportit's 12 kk
 * holds (`periodRange`), so the two pages tell one usual month. The running month is never complete, so it adds nothing.
 */
function usualWindow(ctx: AnalysisContext, range: DateRange): DateRange {
  const lastClosed = monthEnd(addMonths(monthOf(ctx.today), -1));
  const to = range.to < lastClosed ? range.to : lastClosed;
  return { from: `${addMonths(monthOf(to), 1 - OVERVIEW_MONTHS)}-01`, to };
}

export function buildOverview(ctx: AnalysisContext, range: DateRange = { from: ctx.today, to: ctx.today }, lang: Language = DEFAULT_LANGUAGE): Overview {
  const month = monthOf(ctx.today);
  // one report, so a month's bar, the usual line and the categories are the sums Raportit shows for the same months
  const spending = spendingMonthsReport(ctx, { from: `${addMonths(month, 1 - OVERVIEW_MONTHS)}-01`, to: ctx.today }, lang);
  const bars = cashflowOf(ctx, spending);
  const usual = cashflowOf(ctx, spendingMonthsReport(ctx, usualWindow(ctx, range), lang));
  const at = spending.months.length - 1;
  const spent = spending.totals.map((cents, i) => (cents === null ? null : cents - (spending.fromSavings[i] ?? 0)));
  const totalCents = spent[at] ?? 0;
  const top = spending.categories
    .filter((c) => (c.values[at] ?? 0) > 0)
    .sort((a, b) => b.values[at]! - a.values[at]! || a.category.localeCompare(b.category))
    .slice(0, OVERVIEW_CATEGORIES)
    .map((c): OverviewCategory => ({ category: c.category, label: c.label, cents: c.values[at]!, usualCents: c.typicalCents }));
  return {
    income: { cents: monthIncome(ctx, month), earnedCents: earnedIncome(ctx, month) },
    ...bars,
    usualSpendCents: usual.usualSpendCents,
    usualMonths: usual.usualMonths,
    completeTotals: usual.completeTotals,
    categories: {
      rows: top,
      otherCents: (spending.totals[at] ?? 0) - top.reduce((sum, c) => sum + c.cents, 0),
      otherCount: spending.categories.filter((c) => (c.values[at] ?? 0) !== 0).length - top.length,
      totalCents,
      fromSavingsCents: spending.fromSavings[at] ?? 0,
      // a category's usual reads its own months, fewer than the chart's when a card's rows are missing from some
      usualMonths: spending.categoryMonths,
    },
  };
}
