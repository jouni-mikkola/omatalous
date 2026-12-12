/**
 * "Valmis kuukausi": the one yardstick every view uses to say which months may be compared. A running month, or one the
 * history does not cover from the 1st, is never part of it, and fewer than three months say nothing. A comparison by
 * category or by day also says nothing while those months hold card bills the rows do not itemise or that precede a
 * linked card's history (`cardsBreakUsual`). The figure read from these months is the expected spending
 * (`expected.ts`, ADR 0021); the gate a cause must pass is defined here once (ADR 0004). The page's "Säännölliset tulot
 * kuussa" is another figure over the same six months: the income report's median of regular income only
 * (`stability.medianCents`). See docs/MONEY_FLOWS.md.
 */
import { dayNumber, fromMonthIndex, monthEnd, monthIndex } from "../dates.ts";
import { GATE_FLOOR_CENTS, GATE_SHARE, MIN_COMPARE_MONTHS, USUAL_MONTHS } from "../thresholds.ts";
import { type AnalysisContext, historyCovers, spendRows } from "./context.ts";
import { accountCovers, coverage, LEFT_OUT_SHARE, monthKnown, rowsMissing } from "./coverage.ts";
import { bookedSpendSelect, earnedOf, earnedSelect, incomeCentsOf, incomeSelect, spendOf, sumOf } from "./counted.ts";
import type { IsoDate } from "../types.ts";
import type { expectedFor } from "./expected.ts";
import type { DayRange } from "./period.ts";

/** The accounts with a row in each month (`2026-09`), found once per context. */
const rowAccounts = new WeakMap<AnalysisContext, Map<string, Set<string>>>();

export function accountsWithRows(ctx: AnalysisContext, month: string): ReadonlySet<string> {
  let byMonth = rowAccounts.get(ctx);
  if (!byMonth) {
    rowAccounts.set(ctx, (byMonth = new Map()));
    for (const t of ctx.txs) {
      const label = t.bookingDate.slice(0, 7);
      let ids = byMonth.get(label);
      if (!ids) byMonth.set(label, (ids = new Set()));
      ids.add(t.accountId);
    }
  }
  return byMonth.get(month) ?? new Set();
}

/** The days a reader knows its rows are complete on (`rowsComplete`). */
type RowBounds = { from: IsoDate | null; today: IsoDate };

/**
 * The month (`2026-09`) has ended and the accounts a reader sums were in the data from the 1st (`accountCovers`). A
 * reader of the household total passes no accounts: the accounts with a row in the month are the ones it sums, so an
 * account connected later does not make the months before it incomplete, and its own first month is. A month without
 * a row is judged by the history of all rows. A month whose rows are missing on an account in daily use
 * (`rowsMissing`) is incomplete for that account, and for the household when the account carries a share of its
 * spending. `rows` narrows it further for a reader that knows the days its rows are complete on (`rowsComplete`):
 * the month must also end before `rows.today` and start after `rows.from`.
 */
export function isCompleteMonth(ctx: AnalysisContext, month: string, accounts?: Iterable<string>, rows?: RowBounds): boolean {
  const ids = accounts && [...accounts];
  return !rowsMissing(ctx, month, ids) && coveredMonth(ctx, month, ids, rows);
}

/** `isCompleteMonth` but for missing rows: the month has ended and the accounts were in the data from its 1st. */
function coveredMonth(ctx: AnalysisContext, month: string, ids: readonly string[] | undefined, rows?: RowBounds): boolean {
  if (monthEnd(month) >= (rows?.today ?? ctx.today)) return false;
  // a month before the accounts the household lives on were connected: a small account's rows there are no month's money
  if (!monthKnown(ctx, month)) return false;
  const from = `${month}-01`;
  if (rows && !historyCovers({ dataFrom: rows.from }, from)) return false;
  if (ids) return accountCovers(ctx, ids, from);
  const own = accountsWithRows(ctx, month);
  return own.size ? accountCovers(ctx, own, from) : historyCovers(ctx, from);
}

/**
 * `isCompleteMonth` for a reader of income: a credit card that joins in the month leaves it complete. Pay, benefits
 * and transfers from people never come to a card, and the refunds a card had before it joined were taken off its bills,
 * so the months before hold none of them either. Without this, the month a card was connected drops out of every
 * income average, and a kind of income paid only that month averages nothing.
 */
export function isCompleteIncomeMonth(ctx: AnalysisContext, month: string): boolean {
  return !incomeRowsMissing(ctx, month) && incomeCovered(ctx, month);
}

const cardIds = (ctx: AnalysisContext): ReadonlySet<string> => new Set(ctx.accounts.filter((a) => a.type === "credit_card").map((a) => a.id));

/** The household's gate of missing rows, as `isCompleteMonth` has it, without the cards. */
const incomeRowsMissing = (ctx: AnalysisContext, month: string): boolean => rowsMissing(ctx, month, undefined, cardIds(ctx));

/** `coveredMonth` over the accounts with rows that are no card. */
function incomeCovered(ctx: AnalysisContext, month: string): boolean {
  const cards = cardIds(ctx);
  if (!monthKnown(ctx, month)) return false;
  const own = [...accountsWithRows(ctx, month)].filter((id) => !cards.has(id));
  // spelled out: coveredMonth with no accounts would judge a month of card rows only by the card's first day
  return own.length ? coveredMonth(ctx, month, own) : monthEnd(month) < ctx.today && historyCovers(ctx, `${month}-01`);
}

/**
 * The complete months for a reader of income right before `month`, at most `n`, oldest first: the months that pass
 * `isCompleteIncomeMonth`, with the one run of months whose rows are missing skipped, as `completeMonthsBefore` does for
 * spending. A card joining or paying bills never leaves a month out, since income never comes to a card.
 */
export function completeIncomeMonthsBefore(ctx: AnalysisContext, month: string, n: number = USUAL_MONTHS): string[] {
  const out: string[] = [];
  let skipped: number | null = null;
  for (let i = monthIndex(month) - 1; out.length < n; i--) {
    const label = fromMonthIndex(i);
    if (isCompleteIncomeMonth(ctx, label)) out.push(label);
    else if ((skipped === null || skipped === i + 1) && incomeRowsMissing(ctx, label) && incomeCovered(ctx, label)) skipped = i;
    else break;
  }
  return out.reverse();
}

/**
 * The complete months right before `month`, at most `n`, oldest first (for the accounts a reader sums, see
 * `isCompleteMonth`). It stops at the first month that is not complete, so a history that starts later gives fewer
 * (none when `month` itself is in the future). One month is skipped instead: the month an account joined, when that
 * is all that makes it incomplete and the joining accounts are credit cards paid by card bills in the month before, or
 * carry under `LEFT_OUT_SHARE` of the spending from that month up to `month`: a card whose purchases were in the bills
 * before does not cut the household's usual level off, a large card with no bills before and a main account do. A
 * reader that names its accounts stops at a month those accounts do not cover: a figure made of some accounts' rows (a
 * category's or a theme's usual level and monthly mean) passes the accounts its rows are on, so a card linked late
 * stops its own categories, and the categories of the other accounts keep their months. Every reader skips one run of
 * months whose rows are missing (`rowsMissing`) and reads the whole months before it; a second run stops it. So the
 * months it gives may have a gap: a reader that needs a run of consecutive months checks for one.
 */
export function completeMonthsBefore(ctx: AnalysisContext, month: string, n: number = USUAL_MONTHS, accounts?: Iterable<string>, rows?: RowBounds): string[] {
  const ids = accounts && [...accounts];
  const out: string[] = [];
  let skipped: number | null = null;
  for (let i = monthIndex(month) - 1; out.length < n; i--) {
    const label = fromMonthIndex(i);
    if (isCompleteMonth(ctx, label, ids, rows)) out.push(label);
    else if (!ids && joinedSmall(ctx, label, month, rows)) continue;
    else if ((skipped === null || skipped === i + 1) && rowsMissing(ctx, label, ids) && coveredMonth(ctx, label, ids, rows)) skipped = i;
    else break;
  }
  return out.reverse();
}

/** Whether `month` holds a card bill that is no transfer: purchases of a card the rows do not itemise. */
export function paidCardBills(ctx: AnalysisContext, month: string): boolean {
  const from = dayNumber(`${month}-01`);
  const to = dayNumber(monthEnd(month));
  return ctx.txs.some((t) => t.category === "card_bill" && !t.isTransfer && t.day >= from && t.day <= to);
}

/** The accounts that began inside `label` and the others with rows in it, when `label` is incomplete only because some accounts began in it and the others cover it; else null. */
function joinedIn(ctx: AnalysisContext, label: string, rows?: RowBounds): { joined: Set<string>; others: string[] } | null {
  const here = accountsWithRows(ctx, label);
  const joined = new Set([...here].filter((id) => !accountCovers(ctx, [id], `${label}-01`)));
  if (!joined.size || joined.size === here.size) return null;
  const others = [...here].filter((id) => !joined.has(id));
  return isCompleteMonth(ctx, label, others, rows) ? { joined, others } : null;
}

/** Whether credit cards joined in `label` (a card whose purchases were paid as card bills in the month before): the month holds the card's money, as bills before its rows and rows after. */
export function cardsJoinedOnly(ctx: AnalysisContext, label: string, rows?: RowBounds): boolean {
  // an account with a hole in the month has no rows in it, so `joinedIn` does not see it
  if (rowsMissing(ctx, label)) return false;
  const found = joinedIn(ctx, label, rows);
  if (!found) return false;
  const cards = new Set(ctx.accounts.filter((a) => a.type === "credit_card").map((a) => a.id));
  return [...found.joined].every((id) => cards.has(id)) && paidCardBills(ctx, fromMonthIndex(monthIndex(label) - 1));
}

/** Is `label` incomplete only because accounts began in it, and are they cards paid by bills before or carry under `LEFT_OUT_SHARE` of the spending from `label` to before `month`? */
function joinedSmall(ctx: AnalysisContext, label: string, month: string, rows?: RowBounds): boolean {
  const found = joinedIn(ctx, label, rows);
  if (!found) return false;
  if (cardsJoinedOnly(ctx, label, rows)) return true;
  const { joined } = found;
  let all = 0;
  let theirs = 0;
  for (const t of bookedSpendSelect(ctx, { fromDay: dayNumber(`${label}-01`), toDay: dayNumber(monthEnd(fromMonthIndex(monthIndex(month) - 1))) }).counted) {
    all += spendOf(t);
    if (joined.has(t.accountId)) theirs += spendOf(t);
  }
  return all > 0 && theirs < LEFT_OUT_SHARE * all;
}

/**
 * Whether `month` holds a card's purchases in no category: a card bill that is no transfer (a card never connected, or
 * connected later and paid by bills before), or a month before the history of a connected card with rows begins. The
 * household total ignores a card connected later, so such a month is complete; its categories lack the card's purchases.
 */
function cardGapIn(ctx: AnalysisContext, month: string): boolean {
  return paidCardBills(ctx, month) || cardRowsMissingIn(ctx, month);
}

/**
 * Whether `month` comes before the rows of a connected card begin, so its purchases are in no category of the month.
 * A card with no rows counts in no month: its bills, however timed, are the categories' card bill.
 */
export function cardRowsMissingIn(ctx: AnalysisContext, month: string): boolean {
  const { began } = coverage(ctx);
  return ctx.accounts.some((a) => a.type === "credit_card" && Number.isFinite(began(a.id)) && !accountCovers(ctx, [a.id], `${month}-01`));
}

/**
 * Whether the months the expected figure is read from (at least three) hold a gap of card purchases (`cardGapIn`): the
 * month in hand holds the purchases of a linked card in their categories where those months hold nothing or a bill, so
 * a comparison by category or by day says what the data does not hold. Month totals are comparable (a bill counts as
 * spending), so the expected spending and the buffer read through it. A figure passes its own months (`usualBase`, which
 * start at a card connected later when no card bill came before it): a gap before them is in no month it reads. Without
 * them the complete months before `month` are read, which tells a short base after a late card from a short history.
 */
export function cardsBreakUsual(ctx: AnalysisContext, month: string, months: readonly string[] = completeMonthsBefore(ctx, month)): boolean {
  return months.length >= MIN_COMPARE_MONTHS && coveredMonths(ctx, months).length < months.length;
}

/** The months of `months` whose categories hold every card's purchases: no card bill stands in for them and no linked card begins after them (`cardGapIn`). A month outside it keeps its total. */
export function coveredMonths(ctx: AnalysisContext, months: readonly string[]): string[] {
  return months.filter((m) => !cardGapIn(ctx, m));
}

interface MonthSums {
  /** Spending (consumption + debt) on days 1 to d at index d − 1: a running month is set against the same days. */
  through: number[];
}

const ZERO: MonthSums = { through: new Array<number>(31).fill(0) };
const sums = new WeakMap<AnalysisContext, Map<string, MonthSums>>();
const earnedSums = new WeakMap<AnalysisContext, Map<string, number>>();
const incomeSums = new WeakMap<AnalysisContext, Map<string, number>>();

/** The days of a month. */
const monthDays = (month: string): DayRange => ({ fromDay: dayNumber(`${month}-01`), toDay: dayNumber(monthEnd(month)) });

/** A month's spending, summed once per context from the rows `bookedSpendSelect` counts. */
function monthSums(ctx: AnalysisContext, month: string): MonthSums {
  let byMonth = sums.get(ctx);
  if (!byMonth) sums.set(ctx, (byMonth = new Map()));
  let e = byMonth.get(month);
  if (!e) {
    const r = monthDays(month);
    const rows = bookedSpendSelect(ctx, r).counted;
    if (!rows.length) e = ZERO;
    else {
      e = { through: new Array<number>(31).fill(0) };
      for (const t of rows) e.through[Number(t.bookingDate.slice(8, 10)) - 1]! += spendOf(t);
      for (let d = 1; d < 31; d++) e.through[d]! += e.through[d - 1]!;
    }
    byMonth.set(month, e);
  }
  return e;
}

/** A month's earned income (`isEarnedIncome`): what `expectedIncome` is the mean of. */
export function earnedIncome(ctx: AnalysisContext, month: string): number {
  let cache = earnedSums.get(ctx);
  if (!cache) earnedSums.set(ctx, (cache = new Map()));
  let cents = cache.get(month);
  if (cents === undefined) {
    cents = sumOf(earnedSelect(ctx, monthDays(month)).counted, earnedOf);
    cache.set(month, cents);
  }
  return cents;
}

/** A month's income, all of it (the figure Tulot): the rows the cash flow report and the income report's month table count. `earnedIncome` is the part of it that is earned. */
export function monthIncome(ctx: AnalysisContext, month: string): number {
  let cache = incomeSums.get(ctx);
  if (!cache) incomeSums.set(ctx, (cache = new Map()));
  let cents = cache.get(month);
  if (cents === undefined) {
    cents = sumOf(incomeSelect(ctx, monthDays(month)).counted, incomeCentsOf);
    cache.set(month, cents);
  }
  return cents;
}

/** A month's spending (consumption + debt) on its days 1 to `day`; 31 is the whole month. */
export function spendingThrough(ctx: AnalysisContext, month: string, day = 31): number {
  return monthSums(ctx, month).through[Math.min(31, Math.max(1, day)) - 1]!;
}

/**
 * The smallest figure worth its own line against `baseCents` a month: 2 % of it, at least `floorCents` (10 €). The
 * income views pass their own floor.
 */
export function gateFor(baseCents: number, floorCents: number = GATE_FLOOR_CENTS): number {
  return Math.max(floorCents, Math.round(GATE_SHARE * baseCents));
}

/** The expected figure of a month (`expectedFor`), read here by its type alone: expected.ts imports this file. */
type ExpectedFigure = NonNullable<ReturnType<typeof expectedFor>>;

/** A category's spending on a month's days 1 to `day` beside its usual to the same day. */
export interface UsualToDay {
  category: string;
  /** Spent on the days 1 to `day`, in cents: the rows the month table counts (`spendRows`). */
  cents: number;
  /** The usual to the same day: the category's expected spending (ADR 0021), 0 for a category the base months lack. */
  usualCents: number;
  /** `cents − usualCents`: above zero is more than usual. */
  gapCents: number;
}

/**
 * Each category of `expected`'s month with what it has cost on the days 1 to `day` and its usual to the same day, the
 * largest gap first, so the category that explains the month leads. A category is listed when it has spending or a
 * usual. The usual is the expected figure's own (`expected.at(day).categories`), so the usuals add up to its headline.
 */
export function usualToDay(ctx: AnalysisContext, expected: ExpectedFigure, day: number): UsualToDay[] {
  const at = expected.at(day);
  const usual = new Map(at.categories.map((c) => [c.category, c.cents] as const));
  const spent = new Map<string, number>();
  const from = dayNumber(`${expected.month}-01`);
  for (const t of spendRows(ctx, { fromDay: from, toDay: Math.min(from + at.day - 1, dayNumber(monthEnd(expected.month))) })) if (t.spend) spent.set(t.category, (spent.get(t.category) ?? 0) + t.spend);
  return [...new Set([...spent.keys(), ...usual.keys()])]
    .map((category): UsualToDay => {
      const cents = spent.get(category) ?? 0;
      const usualCents = usual.get(category) ?? 0;
      return { category, cents, usualCents, gapCents: cents - usualCents };
    })
    .filter((c) => c.cents !== 0 || c.usualCents !== 0)
    .sort((a, b) => b.gapCents - a.gapCents || a.category.localeCompare(b.category));
}
