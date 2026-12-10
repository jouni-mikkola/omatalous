// Decision: is the buffer growing and the debt shrinking
import { bufferCash } from "../analysis/buffer-cash.ts";
import { type BalanceChange, balanceChange, balanceDays, totalOn } from "../analysis/balance-change.ts";
import { type BalanceWalk, balanceWalk } from "../analysis/balance-walk.ts";
import { debtsOf } from "../analysis/card-settled.ts";
import type { AnalysisContext } from "../analysis/context.ts";
import type { DateRange } from "../analysis/period.ts";
import { dayNumber, fromDayNumber, fromMonthIndex, monthEnd } from "../dates.ts";
import { buildHoldings, type Holdings, isHeldAccount } from "../holdings.ts";
import { debtOutsideAccountsOn } from "../household-debts.ts";
import { type AccountType, type BalanceInput, type IsoDate, NO_INPUTS, type UserInputs } from "../types.ts";
import { NET_CHANGE_DAYS, ROW_CHANGE_DAYS } from "../thresholds.ts";
import { knownMonths, monthLabels, rangeMonthIndexes } from "./shared.ts";

/** Defined in types.ts, below analysis and reports, because the dashboard reads balances too. */
export type { BalanceInput };

interface BalanceSeries {
  accountId: string;
  /** With the owner's name in brackets when the account is shared with the viewer: two "Käyttötili" must be told apart. */
  name: string;
  type: AccountType;
  /** Whose account it is when a household member shared it with the viewer; null for the viewer's own. */
  ownerName: string | null;
  /** When the balance this series is counted from was given (an ISO timestamp), null when unknown. */
  balanceAt: string | null;
  /** The day that balance stands for, where the walk back and forward starts: the day of `balanceAt`, or today when unknown. */
  asOf: IsoDate;
  /**
   * Balance at the end of each month, today's balance for the month in progress; null before the account's first
   * transaction (or, with no transactions, before `asOf`).
   */
  values: (number | null)[];
  /**
   * The account's part of the report's `change`: its end-of-day balance on `change.to` less that on `change.from`, so
   * the accounts' changes add up to the total's. null when the report has no change.
   */
  changeCents: number | null;
}

export interface BalanceReport {
  months: string[];
  accounts: BalanceSeries[];
  /**
   * The accounts that hold money (`isHeldAccount`, the ones `holdings.accountsCents` adds) added up at each month end:
   * the one saldo, with no card and no loan account in it. An account that has not started yet adds nothing, so early months are an estimate; null when no account
   * has a value yet, and in a month before the household's accounts began (`knownMonths`): the sum of a small account
   * alone is no picture of the household.
   */
  total: (number | null)[];
  /**
   * The money on the accounts less the debts at each month end: the accounts' total with the cards' and loan accounts'
   * balances (a card in debt takes from it) less the saved loans with no account behind
   * them (`debtOutsideAccountsOn`), each at its balance on that day (`loanBalanceOn`). Connected cards and loan
   * accounts are counted, and so is a saved loan linked to one: its account tells it, at every month end
   * the account has a balance for, and at a month end before that the loan counts as typed, like one with no link.
   * No home, no investments and no other property are in it, so it is no net worth.
   * Null where `total` is, and in a month that ends before such a saved loan's balance was told. The same as `total`
   * for a household without saved loans. A saved loan that is also a connected account and is not linked to it is
   * taken twice (`maybeTwice` and `overdraftTwice` of `household-debts.ts` name them, and the Lainat report says them).
   */
  accountsLessDebt: (number | null)[];
  /**
   * What is owed on the credit cards at each month end (today's for the month in progress): the debt of each card with a balance on
   * the day, added up, 0 for a card in credit. Null in a month `total` is, and where no card has a balance yet.
   */
  cardDebt: (number | null)[];
  /** The first day any credit card has a balance (its first row), null without a card: the months before it have no card debt in `cardDebt`, though a card may have been owed then. */
  cardsFrom: IsoDate | null;
  /**
   * What each row of the accounts and cards shows moved over the `ROW_CHANGE_DAYS` before today: an account's balance, a card's debt
   * (a card that owes more is a plus). Null for an account not known on the earlier day.
   */
  rowChanges: { from: IsoDate; byAccount: { accountId: string; cents: number | null }[] };
  /**
   * What the household owes today, the one debt total (`householdDebts`; null when a loan's balance is not known on the
   * day, as in Lainat), and the part of it no account holds, the saved loans that are linked to none: what today's
   * `accountsLessDebt` takes from `total`.
   */
  debt: { day: IsoDate; cents: number | null; savedCents: number };
  /**
   * The accounts of `total` added up at the end of each day from `from` to the range's end or today: the line the balance chart
   * draws, so its dips are the days the money went. null on a day an account is not known yet or is blanked.
   */
  daily: { from: IsoDate; cents: (number | null)[] };
  /**
   * `daily` with the cards' and loan accounts' balances, less the saved loans with no account behind them on each day (`debtOutsideAccountsOn`), on the same days as
   * `daily`: the line of Varat velkojen jälkeen, built from the stored balances and loans with nothing of its own stored.
   * null on a day `daily` is, and on a day a saved loan's balance was not told yet: such a day is skipped, never drawn as 0.
   */
  netWorth: { from: IsoDate; cents: (number | null)[] };
  /**
   * `netWorth` on its last day less its value `NET_CHANGE_DAYS` days before, with that earlier day: the chip of the net figure.
   * Null when the line is shorter than that or either day is unknown.
   */
  netChange: { from: IsoDate; cents: number } | null;
  /**
   * What the household owes in cards and loans (the accounts' total less the total after debts) at each month end, null where either is; the
   * line of the Vuosi card Velat.
   */
  owed: (number | null)[];
  /** What is owed on the first day of `daily` with a known figure (`from`) and today (`nowCents`), and the change between them; null when none is known. */
  owedChange: { from: IsoDate; startCents: number; nowCents: number; cents: number } | null;
  /** The one change of Saldot (`balanceChange`); null when no baseline day is known. */
  change: BalanceChange | null;
  /** The lowest end-of-day total of the range and the first day it was reached (`lowestDayBalance`); null when an account is not known at the start. */
  lowest: { day: IsoDate; cents: number } | null;
  /** The highest end-of-day total of `daily`, the line the chart draws, and the first day it was reached; null when no day is known. The answer above the chart names it beside today's, so the two read one series. */
  peak: { day: IsoDate; cents: number } | null;
  /**
   * The change at each month end from the month before: `total[i]` less `total[i - 1]`, so the column is the plain
   * difference of the balances shown. An account that has its first value in month `i` brings its whole balance with it, and
   * one that has no value any more takes it away; null where `total` of either month is unknown.
   */
  monthChange: (number | null)[];
  /**
   * The accounts in view that are in no total, no line and no row above, each with what is known of it: in another
   * currency its balance in that currency (`foreign`, never added to euros), with no balance told `foreign` is null.
   */
  missing: { accountId: string; name: string; type: AccountType; foreign: { currency: string; cents: number } | null }[];
  /** What the household has and owes today, laid out for the first page: the same answer as `DashboardData.holdings`. */
  holdings: Holdings;
  /** The buffer in months of expected spending, as `bufferReport` tells it (`bufferCash`) (negative when the card debt and the bills exceed the cash); null when it cannot be told. */
  bufferMonths: number | null;
}

/** The last day of `net` (which starts on day number `from`) less the day `NET_CHANGE_DAYS` before it; null when the line is shorter or either day is not known. */
function netChangeOf(from: number, net: readonly (number | null)[]): { from: IsoDate; cents: number } | null {
  const last = net.length - 1;
  const now = net[last];
  const before = net[last - NET_CHANGE_DAYS];
  return now == null || before == null ? null : { from: fromDayNumber(from + last - NET_CHANGE_DAYS), cents: now - before };
}

/** The first day with the highest known value of daily totals that start on day number `from`. */
function peakDay(from: number, daily: readonly (number | null)[]): { day: IsoDate; cents: number } | null {
  let peak: { day: number; cents: number } | null = null;
  for (const [i, cents] of daily.entries()) {
    if (cents !== null && (peak === null || cents > peak.cents)) peak = { day: from + i, cents };
  }
  return peak && { day: fromDayNumber(peak.day), cents: peak.cents };
}

/**
 * The lowest end-of-day balance of the accounts added up, from the end of `fromDay` to the end of `toDay`, and the
 * first day it was reached. A move between the accounts cancels out. Null when an account is not known on `fromDay`:
 * the walk cannot tell what it held before its first row.
 */
function lowestDayBalance(walks: readonly BalanceWalk[], fromDay: number, toDay: number): { cents: number; day: number } | null {
  if (!walks.length || fromDay > toDay || walks.some((w) => w.firstDay > fromDay)) return null;
  const total = (day: number) => walks.reduce((s, w) => s + w.at(day)!, 0);
  // the sum changes only on a day some account has a row, so those days and the first day are all there is to look at
  const days = [...new Set(walks.flatMap((w) => w.days.filter((d) => d > fromDay && d <= toDay)))].sort((a, b) => a - b);
  let low = { cents: total(fromDay), day: fromDay };
  for (const day of days) {
    const cents = total(day);
    if (cents < low.cents) low = { cents, day };
  }
  return low;
}

/**
 * Month-end balances from the day walk (`balanceWalk`) of each account with a balance, and net worth: the accounts
 * less the loans the user saved (`inputs`), which no account holds.
 */
export function balanceReport(ctx: AnalysisContext, range: DateRange, accounts: readonly BalanceInput[], inputs: UserInputs = NO_INPUTS): BalanceReport {
  const months = rangeMonthIndexes(range);
  const monthEnds = months.map((i) => {
    const m = fromMonthIndex(i);
    return dayNumber(monthEnd(m));
  });
  const walks = new Map<string, BalanceWalk>();
  const every = accounts.flatMap((a): BalanceSeries[] => {
    const walk = balanceWalk(ctx, a);
    if (!walk) return [];
    walks.set(a.id, walk);
    // the month in progress ends today as far as the books go
    const values = monthEnds.map((end) => walk.at(Math.min(end, ctx.todayDay)));
    return [{ accountId: a.id, name: a.name, type: a.type, ownerName: a.ownerName, balanceAt: a.balanceAt, asOf: fromDayNumber(walk.asOfDay), values, changeCents: null as number | null }];
  });
  // one saldo (`isHeldAccount`): the accounts that hold money, as the head of the page adds them. A card's and a loan account's balance is a debt and only the net figure reads it
  const holding = new Set(accounts.filter(isHeldAccount).map((a) => a.id));
  const series = every.filter((s) => holding.has(s.accountId));
  const known = knownMonths(ctx, monthLabels(months));
  const totalOf = (list: readonly BalanceSeries[]) =>
    monthEnds.map((end, m) => {
      if (!known[m]) return null;
      // an account blanked by a row in another currency makes the day's total unknown: a total without it would read as the whole
      if (list.some((s) => walks.get(s.accountId)!.blanked(Math.min(end, ctx.todayDay)))) return null;
      let sum = 0;
      let any = false;
      for (const s of list) {
        const v = s.values[m]!;
        if (v === null) continue;
        sum += v;
        any = true;
      }
      return any ? sum : null;
    });
  const total = totalOf(series);
  const withDebts = totalOf(every);
  const debts = debtsOf(ctx, accounts, inputs);
  const cardIds = new Set(accounts.filter((a) => a.type === "credit_card").map((a) => a.id));
  const cardDebt = total.map((held, m) => {
    const owed = every.filter((s) => cardIds.has(s.accountId) && s.values[m] !== null).map((s) => Math.max(0, -s.values[m]!));
    return held === null || owed.length === 0 ? null : owed.reduce((a, b) => a + b, 0);
  });
  const cardStarts = [...cardIds].flatMap((id) => (walks.has(id) ? [walks.get(id)!.firstDay] : []));
  const cardsFrom = cardStarts.length > 0 ? fromDayNumber(Math.min(...cardStarts)) : null;
  const sinceDay = ctx.todayDay - ROW_CHANGE_DAYS;
  const rowChanges = {
    from: fromDayNumber(sinceDay),
    byAccount: every.map((s) => {
      const walk = walks.get(s.accountId)!;
      const now = walk.at(ctx.todayDay);
      const before = walk.at(sinceDay);
      return { accountId: s.accountId, cents: now === null || before === null ? null : cardIds.has(s.accountId) ? before - now : now - before };
    }),
  };
  // a linked loan counts as typed on a day its account has no balance for yet: `total` does not hold it there
  const outside = (day: number) => debtOutsideAccountsOn(debts, fromDayNumber(day), (id) => (walks.get(id)?.at(day) ?? null) !== null);
  const accountsLessDebt = monthEnds.map((end, m) => {
    if (withDebts[m] === null) return null;
    const saved = outside(Math.min(end, ctx.todayDay));
    // a loan that is left out was not told yet on that day: what was owed then is not known
    return saved.unknown.some((u) => !u.counted) ? null : withDebts[m]! - saved.cents;
  });
  const debt = { day: debts.day, cents: debts.totalKnown ? debts.total.cents : null, savedCents: outside(ctx.todayDay).cents };
  const fromDay = dayNumber(range.from);
  const toDay = Math.min(dayNumber(range.to), ctx.todayDay);
  const all = series.map((s) => walks.get(s.accountId)!);
  const low = lowestDayBalance(all, fromDay, toDay);
  const daily: (number | null)[] = [];
  const { fromDay: dailyFrom } = balanceDays(ctx, range);
  for (let d = dailyFrom; d <= toDay && all.length; d++) daily.push(totalOn(all, d));
  // the accounts less every debt, on the same days: the cards and loan accounts count as the debts they are, the saved loans with no account behind them come off
  const everyWalk = [...walks.values()];
  const netWorth = daily.map((held, i) => {
    const cents = held === null ? null : totalOn(everyWalk, dailyFrom + i);
    if (cents === null) return null;
    const saved = outside(dailyFrom + i);
    return saved.unknown.some((u) => !u.counted) ? null : cents - saved.cents;
  });
  const owedDaily = daily.map((held, i) => (held === null || netWorth[i] == null ? null : held - netWorth[i]!));
  const owedFirst = owedDaily.findIndex((c) => c !== null);
  const owedNow = owedDaily.at(-1);
  const owedChange = owedFirst < 0 || owedNow == null ? null : { from: fromDayNumber(dailyFrom + owedFirst), startCents: owedDaily[owedFirst]!, nowCents: owedNow, cents: owedNow - owedDaily[owedFirst]! };
  const owed = total.map((held, m) => (held === null || accountsLessDebt[m] === null ? null : held - accountsLessDebt[m]!));
  // one definition (critic): the total's change and each account's are over the same two days, so the rows add up to the head
  // with no known day before the range the change starts at the first month end known, as the month table's first change does, not on the day the last account began
  const fromFirstDay = balanceChange(all, dailyFrom, toDay);
  const firstEnd = fromFirstDay?.basis === "firstDay" ? monthEnds.find((end) => end < toDay && end >= dayNumber(fromFirstDay.from) && totalOn(all, end) !== null) : undefined;
  const fromEnd = firstEnd === undefined ? null : balanceChange(all, firstEnd + 1, toDay);
  // the balance before the range is still not known: the basis stays `firstDay`
  const moved = fromEnd ? { ...fromEnd, basis: "firstDay" as const } : fromFirstDay;
  const withChange = series.map((s) => ({ ...s, changeCents: moved?.byAccount.get(s.accountId) ?? null }));
  const change = moved && { from: moved.from, to: moved.to, cents: moved.cents, basis: moved.basis };
  // the difference of the totals shown, so an account that opens in between is in the change by its balance and the column reads as what it is
  const monthChange = total.map((t, m) => (t === null || m === 0 || total[m - 1] === null ? null : t - total[m - 1]!));
  // a connected loan with no balance is still in `accountsLessDebt` as the loan was typed: it is not missing from the picture
  const typedDebt = new Set(debts.sources.filter((s) => s.typed !== null).map((s) => s.accountId));
  const missing = accounts.filter((a) => !walks.has(a.id) && !typedDebt.has(a.id)).map((a) => ({ accountId: a.id, name: a.name, type: a.type, foreign: a.foreign ?? null }));
  return { months: monthLabels(months), accounts: withChange, total, monthChange, missing, accountsLessDebt, cardDebt, cardsFrom, rowChanges, debt, daily: { from: fromDayNumber(dailyFrom), cents: daily }, netWorth: { from: fromDayNumber(dailyFrom), cents: netWorth }, netChange: netChangeOf(dailyFrom, netWorth), owed, owedChange, change, lowest: low && { day: fromDayNumber(low.day), cents: low.cents }, peak: peakDay(dailyFrom, daily), holdings: buildHoldings(ctx, accounts, inputs), bufferMonths: bufferCash(ctx, accounts, inputs).months };
}
