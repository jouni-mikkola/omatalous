// Decision: which category to cut: its sum over the period, its average month, and the months and payees behind it
import { groupLabel, spendingLabel } from "../category-names.ts";
import { getCategory } from "../categories.ts";
import { flowSpendOf } from "../analysis/counted.ts";
import { type AnalysisContext, spendRows } from "../analysis/context.ts";
import { categoryTints } from "../analysis/category-totals.ts";
import { type DateRange, toDayRange } from "../analysis/period.ts";
import { addMonths, fromMonthIndex, monthEnd, monthOf } from "../dates.ts";
import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { expectedLevel } from "../analysis/expected.ts";
import { cardRowsMissingIn, gateFor } from "../analysis/usual.ts";
import { largePurchases } from "../analysis/large.ts";
import { roundedShares } from "../analysis/bridge-view.ts";
import { SHARE_CATEGORIES, SPENDING_PAYEES, TINTED_CATEGORIES } from "../thresholds.ts";
import { comparableWith, monthSpan } from "../analysis/coverage.ts";
import { fullMonths, knownMonths, rangeMonthIndexes, reportWindow, whereKnown } from "./shared.ts";

interface SpendingPayee {
  name: string;
  cents: number;
  count: number;
}

interface SpendingCategory {
  category: string;
  label: string;
  /** The colour of the category on every page (`categoryTints`); null outside the six largest of the last twelve complete months. */
  tint: number | null;
  /** The part of the stacked months the category is in (`SpendingGroup.group`). */
  group: string;
  /** One per month of `months`; null in a month the data does not reach (`knownMonths`). */
  values: (number | null)[];
  /** What `values` holds of large purchases (`largePurchases`), per month. */
  large: (number | null)[];
  /** The sum of the category's rows over the range, those of a month the data does not reach too. */
  totalCents: number;
  /**
   * The expected level of the category (`expectedLevel`, the mean of its months) without its large purchases
   * (`largePurchases`); null under `MIN_COMPARE_MONTHS` of them. A category that holds a card's purchases (or the card's
   * bill) reads the `categoryMonths`; every other category reads every complete month, as a card connected late is no
   * part of its history.
   */
  typicalCents: number | null;
  /** The newest complete month less `typicalCents`; null without either. */
  lastDiffCents: number | null;
  /** The newest complete month stands off `typicalCents` by at least the gate of the level (`gateFor`), on either side. False without a level. */
  lastOff: boolean;
  /** The same month a year earlier, one per month of `months`; null where that month is not comparable (`comparableWith`). Its sum is of the accounts both months have. */
  previous: (number | null)[];
  /** Per month of `months`: the largest payees of the category in that month (`SPENDING_PAYEES`); with `otherMonthCents` they add up to `values`. */
  monthPayees: SpendingPayee[][];
  /** Per month: what the payees past the named ones add up to. */
  otherMonthCents: number[];
  /** The largest payees over the months shown, and the rest of them as one sum, so they add up to `totalCents`. */
  payees: SpendingPayee[];
  otherPayeesCents: number;
  /**
   * The part of `totalCents` that is purchases read off a card statement. Tapahtumat lists the bank's rows, so these are
   * in the sum and not in its list. 0 without statements.
   */
  statementCents: number;
}

/**
 * One part of the stacked months: one of the largest groups of categories (Asuminen, Ruoka, Velanhoito) over the months shown, with a colour of its
 * own on every page, or the rest of them as one grey part (`group` "Muut", no tint). A part is the same colour in every month.
 */
interface SpendingGroup {
  /** The catalogue's group (`Category.group`, Finnish), "Muut" for the rest. */
  group: string;
  label: string;
  /** The colour of the part (1 to `TINTED_CATEGORIES`, by size over the months shown); null for the rest. */
  tint: number | null;
  /** Per month of `months`: the categories' `values` of the part added up; null in a month the data does not reach. */
  values: (number | null)[];
  /** `values` as far as they are large purchases. */
  large: (number | null)[];
}

/** The largest categories and the rest of the spending as whole percents of `SpendingMonthsReport.totalCents`, rounded together to 100. */
interface SpendingShares {
  /** The categories with spending above zero, largest first. */
  leading: { category: string; label: string; tint: number | null; shareUnits: number }[];
  /** Every other category together; 0 when the leading ones are all of it. */
  restShareUnits: number;
}

export interface SpendingMonthsReport {
  /** `YYYY-MM`, oldest first: the months of the range the history reaches, 24 at most. */
  months: string[];
  /** The first day the sums count: the start of the range, or of `months` when the range is longer. A link to the rows starts here. */
  from: string;
  /** Per month: it has ended and the accounts were in the data from its 1st. An incomplete month is no monthly figure. */
  complete: boolean[];
  /** Spending per month (`spendRows`: consumption and debt service, a card's purchases on their own days); null in a month the data does not reach, which is no month's spending and in no average. */
  totals: (number | null)[];
  /** The same month a year earlier, one per month of `months`: its spending on the accounts both months have; null where that month is not comparable (`comparableWith`: the accounts left out carry at most a tenth of this month's spending). */
  previousTotals: (number | null)[];
  /** The sum of the rows of the window's months (`window`): the complete months of the range, so it is the figure Rahan lähteet ja käyttö and Tulot ja menot count over. In a `window.fallback` it is the whole range. */
  totalCents: number;
  /**
   * Per month, what `totals` holds of debt paid from a savings account (Säästöistä maksettu). Tulos and the first page's Menot
   * count it once, as Säästöön, so `totals` less this is the Menot of the first page.
   */
  fromSavings: (number | null)[];
  /** The sum of `fromSavings` over the window's months, as `totalCents` is. */
  fromSavingsCents: number;
  /**
   * The months the figures of the report (`totalCents`, the categories' totals, payees and shares) count: the complete months
   * of the range. `left` names the months of the range outside them, oldest first; `runningCents` is the spending so far of
   * the month that has not ended, shown beside the figures and in none of them. In a `fallback` window (no complete month)
   * every row counts and nothing is left out. `from` and `to` are the days the window spans, which a link to the rows of a
   * total starts and ends at (a month left out in the middle is inside them).
   */
  window: { months: string[]; fallback: boolean; left: { month: string; running: boolean }[]; runningCents: number | null; from: string; to: string };
  /**
   * The expected level of the complete months' totals without their large purchases (`largePurchases`), which the
   * categories' levels add up to within rounding unless `cardGap`; null under `MIN_COMPARE_MONTHS` of them. The bars
   * and `totals` keep the large purchases.
   */
  typicalCents: number | null;
  /** `typicalCents` of the spending of the flows (`totals` less `fromSavings`): the usual month the first page's Menot are set against. */
  typicalFlowCents: number | null;
  /** The large purchases (`largePurchases`) in the spending of the flows of the complete months, which `typicalFlowCents` leaves out: those months' `totals` less `fromSavings` less this, over their number, is the usual month. */
  largeFlowCompleteCents: number;
  /** Per month, the large purchases (`largePurchases`) in the spending of the flows: what `largeFlowCompleteCents` adds up over the complete months. */
  largeFlow: number[];
  /** How many months `typicalCents` is the level of. */
  typicalMonths: number;
  /**
   * How many months the categories' levels read: the complete months that hold a connected card's rows where the
   * newest one holds them (`cardRowsMissingIn`). Under `MIN_COMPARE_MONTHS` the categories have no level.
   */
  categoryMonths: number;
  /** Complete months were left out of the categories' levels: they come before a connected card's rows, which the newest complete month has in their categories. */
  cardGap: boolean;
  /** The complete months before a connected card's rows begin: their card purchases are in no category, only in the card bills of the debt service. */
  cardGapMonths: string[];
  /** Index in `months` of the newest complete month; null without one. */
  last: number | null;
  /** Every category with a row in the months shown, largest first. In every month their values add up to the month's total. */
  categories: SpendingCategory[];
  /** The stacked months' parts, the largest first and the rest last; every category belongs to one by its `group`. In every month their values add up to the month's total. */
  groups: SpendingGroup[];
  /** The largest categories as printed shares of `totalCents`, which the whole they are parts of. Empty without spending. */
  shares: SpendingShares;
}

/**
 * Spending by month and by category over the months of the range. A row counts in the month of its day and in its own
 * category, so a month's column, a category's column and the rows Tapahtumat lists for that month and category are one
 * sum (but for purchases read off a card statement, which `statementCents` names). A month that has not
 * ended, or that the accounts do not cover, is shown and left out of the average month.
 */
export function spendingMonthsReport(ctx: AnalysisContext, range: DateRange, lang: Language = DEFAULT_LANGUAGE): SpendingMonthsReport {
  const indexes = rangeMonthIndexes(range, 24, ctx);
  const first = indexes[0]!;
  const months = indexes.map(fromMonthIndex);
  const shown = { from: range.from > `${months[0]}-01` ? range.from : `${months[0]}-01`, to: range.to };
  const full = new Set(fullMonths(ctx, range, indexes).map((m) => m - first));
  const complete = indexes.map((_, i) => full.has(i));
  const counting = reportWindow(ctx, range);
  /** Whether the month at `i` is one the sums count. */
  const counts = (i: number) => counting.has(first + i);
  const known = knownMonths(ctx, months);
  const totals = indexes.map(() => 0);
  const fromSavings = indexes.map(() => 0);
  const large = largePurchases(ctx);
  const largeTotals = indexes.map(() => 0);
  const largeFlowTotals = indexes.map(() => 0);
  const byCategory = new Map<string, { values: number[]; largeValues: number[]; previous: number[]; payees: Map<string, SpendingPayee>; monthPayees: Map<string, SpendingPayee>[]; statementCents: number; cardLinked: boolean }>();
  const blank = (category: string) => ({ values: indexes.map(() => 0), largeValues: indexes.map(() => 0), previous: indexes.map(() => 0), payees: new Map<string, SpendingPayee>(), monthPayees: indexes.map(() => new Map<string, SpendingPayee>()), statementCents: 0, cardLinked: category === "card_bill" });
  // last year's months on the accounts both years hold; a month they do not hold has no outline
  const sameAt = months.map((m) => comparableWith(ctx, monthSpan(addMonths(m, -12)), monthSpan(m))?.shared ?? null);
  const previousTotals = indexes.map(() => 0);
  const offStatement = new Set<unknown>(ctx.explained);
  const cards = new Set(ctx.accounts.filter((a) => a.type === "credit_card").map((a) => a.id));
  for (const t of spendRows(ctx, toDayRange(shown))) {
    if (!t.spend || t.month < first) continue;
    const i = t.month - first;
    totals[i]! += t.spend;
    fromSavings[i]! += t.spend - flowSpendOf(t);
    const e = byCategory.get(t.category) ?? blank(t.category);
    e.values[i]! += t.spend;
    const inMonth = e.monthPayees[i]!;
    const monthly = inMonth.get(t.merchant) ?? { name: t.merchant, cents: 0, count: 0 };
    monthly.cents += t.spend;
    monthly.count += 1;
    inMonth.set(t.merchant, monthly);
    if (cards.has(t.accountId) || offStatement.has(t)) e.cardLinked = true;
    // money back for a large purchase leaves with it (as in the themes), or the level is lowered by a refund of a sum it left out
    if (large.has(ctx.returns.get(t.id) ?? t.id)) {
      e.largeValues[i]! += t.spend;
      largeTotals[i]! += t.spend;
      largeFlowTotals[i]! += flowSpendOf(t);
    }
    // the payees and the part read off statements are sums of the window's months, as the category's total is
    if (counts(i)) {
      if (offStatement.has(t)) e.statementCents += t.spend;
      // by the name Tapahtumat filters on, so a payee's link opens the rows of its sum
      const name = t.merchant;
      const payee = e.payees.get(name) ?? { name, cents: 0, count: 0 };
      payee.cents += t.spend;
      payee.count += 1;
      e.payees.set(name, payee);
    }
    byCategory.set(t.category, e);
  }
  for (const t of spendRows(ctx, toDayRange({ from: `${fromMonthIndex(first - 12)}-01`, to: monthEnd(fromMonthIndex(indexes[indexes.length - 1]! - 12)) }))) {
    const i = t.month + 12 - first;
    if (!t.spend || i < 0 || i >= indexes.length || !sameAt[i]?.has(t.accountId)) continue;
    previousTotals[i]! += t.spend;
    // a category with no row in the months shown is no row of the list, so last year's rows of it have no outline to draw
    const e = byCategory.get(t.category);
    if (e) e.previous[i]! += t.spend;
  }
  const completeAt = indexes.map((_, i) => i).filter((i) => complete[i]);
  const last = completeAt.length ? completeAt[completeAt.length - 1]! : null;
  // A month before a connected card's rows begin has its purchases in no category (a bill at most), so it lowers the
  // level of every category the card buys in and the newest month looks dear. A category's level reads the months that
  // hold the card as the newest one does; the month totals stay comparable (a bill is spending). A bill paid early or
  // late moves no month out: a card never connected is a bill in every month.
  const gapAt = new Set(completeAt.filter((i) => cardRowsMissingIn(ctx, months[i]!)));
  const categoryAt = last === null ? [] : completeAt.filter((i) => gapAt.has(i) === gapAt.has(last));
  // only a category that holds the card's purchases or its bill is short of months before the card: the rent and the
  // other categories of the accounts that were there all along keep every complete month
  const typicalCents = expectedLevel(completeAt.map((i) => totals[i]! - largeTotals[i]!));
  const tints = categoryTints(ctx);
  // the parts of the stacked months: the largest groups over every month shown keep a colour, the others are one grey part
  const REST = "Muut";
  const groupSums = new Map<string, number>();
  for (const [category, { values }] of byCategory) {
    const group = getCategory(category).group;
    groupSums.set(group, (groupSums.get(group) ?? 0) + values.reduce((s, v) => s + v, 0));
  }
  const leadingGroups = [...groupSums.entries()]
    .filter(([group, cents]) => group !== REST && cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TINTED_CATEGORIES)
    .map(([group]) => group);
  const partOf = (category: string) => (leadingGroups.includes(getCategory(category).group) ? getCategory(category).group : REST);
  const partValues = (part: string, pick: "values" | "largeValues") =>
    whereKnown(
      indexes.map((_, i) => [...byCategory].reduce((s, [category, e]) => (partOf(category) === part ? s + e[pick][i]! : s), 0)),
      known,
    );
  const groups: SpendingGroup[] = [...leadingGroups, REST].map((group, i) => ({
    group,
    label: groupLabel(group, lang),
    tint: group === REST ? null : i + 1,
    values: partValues(group, "values"),
    large: partValues(group, "largeValues"),
  }));
  const categories = [...byCategory.entries()]
    .map(([category, { values, largeValues, previous, payees, monthPayees, statementCents, cardLinked }]) => {
      const totalCents = values.reduce((s, v, i) => (counts(i) ? s + v : s), 0);
      const levelAt = cardLinked ? categoryAt : completeAt;
      const typicalCents = expectedLevel(levelAt.map((i) => values[i]! - largeValues[i]!));
      const topPayees = monthPayees.map((m) => [...m.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name)).slice(0, SPENDING_PAYEES));
      const named = [...payees.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name)).slice(0, SPENDING_PAYEES);
      return {
        category,
        label: spendingLabel(getCategory(category), lang),
        tint: tints.get(category) ?? null,
        group: partOf(category),
        values: whereKnown(values, known),
        large: whereKnown(largeValues, known),
        totalCents,
        typicalCents,
        lastDiffCents: typicalCents !== null && last !== null ? values[last]! - typicalCents : null,
        lastOff: typicalCents !== null && last !== null && Math.abs(values[last]! - typicalCents) >= gateFor(typicalCents),
        previous: previous.map((v, i) => (sameAt[i] ? v : null)),
        monthPayees: topPayees,
        otherMonthCents: topPayees.map((p, i) => values[i]! - p.reduce((s, x) => s + x.cents, 0)),
        payees: named,
        otherPayeesCents: totalCents - named.reduce((s, p) => s + p.cents, 0),
        statementCents,
      };
    })
    .sort((a, b) => b.totalCents - a.totalCents || a.category.localeCompare(b.category));
  const totalCents = totals.reduce((s, v, i) => (counts(i) ? s + v : s), 0);
  // the month that has not ended: its spending so far stands beside the figures, not in them
  const runningAt = counting.fallback ? -1 : months.findIndex((m) => monthEnd(m) >= ctx.today && m <= monthOf(ctx.today));
  const leading = categories.filter((c) => c.totalCents > 0).slice(0, SHARE_CATEGORIES);
  const leadingCents = leading.reduce((s, c) => s + c.totalCents, 0);
  // money back in a category can leave the leading ones above the total: the whole is then what they add up to
  const whole = Math.max(totalCents, leadingCents);
  const units = roundedShares([...leading.map((c) => c.totalCents), whole - leadingCents], whole, 0, 100);
  const shares: SpendingShares = whole > 0 ? { leading: leading.map((c, i) => ({ category: c.category, label: c.label, tint: c.tint, shareUnits: units[i] ?? 0 })), restShareUnits: units[leading.length] ?? 0 } : { leading: [], restShareUnits: 0 };
  const typicalFlowCents = expectedLevel(completeAt.map((i) => totals[i]! - fromSavings[i]! - largeFlowTotals[i]!));
  return {
    months,
    from: shown.from,
    complete,
    // the cells of an unknown month are null, the sums still hold every row: money spent is money spent
    totals: whereKnown(totals, known),
    previousTotals: previousTotals.map((v, i) => (sameAt[i] ? v : null)),
    totalCents,
    fromSavings: whereKnown(fromSavings, known),
    fromSavingsCents: fromSavings.reduce((s, v, i) => (counts(i) ? s + v : s), 0),
    window: {
      months: counting.months,
      fallback: counting.fallback,
      left: counting.left,
      runningCents: runningAt >= 0 && known[runningAt] ? totals[runningAt]! : null,
      from: counting.fallback || `${counting.months[0]}-01` <= shown.from ? shown.from : `${counting.months[0]}-01`,
      to: counting.fallback || monthEnd(counting.months.at(-1)!) >= range.to ? range.to : monthEnd(counting.months.at(-1)!),
    },
    typicalCents,
    typicalFlowCents,
    largeFlowCompleteCents: completeAt.reduce((s, i) => s + largeFlowTotals[i]!, 0),
    largeFlow: largeFlowTotals,
    typicalMonths: completeAt.length,
    categoryMonths: categoryAt.length,
    cardGap: categoryAt.length < completeAt.length,
    cardGapMonths: last !== null && !gapAt.has(last) ? completeAt.filter((i) => gapAt.has(i)).map((i) => months[i]!) : [],
    last,
    categories,
    groups,
    shares,
  };
}
