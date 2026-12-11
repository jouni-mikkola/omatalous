import type { RowParts } from "./row-parts.ts";
import { type CategoryKind, getCategory } from "../categories.ts";
import { dayNumber, monthIndex, weekdayOf } from "../dates.ts";
import { isMobilePay, type RegisterAnswer } from "../industry.ts";
import type { ForeignDay } from "../foreign-rows.ts";
import { fold } from "../merchant.ts";
import { withContracts } from "../contract.ts";
import { detectRecurring, type RecurringSeries } from "../recurring.ts";
import { settlePaidElsewhere } from "../recurring-settled.ts";
import { normalizeIban } from "../transfers.ts";
import type { Account, IsoDate, Transaction } from "../types.ts";
import { hasPayeeForm } from "../wording.ts";
import { loanPaymentAccounts } from "../loan-payment.ts";
import { type Flows, flowsOf, incomeOf, type PeriodTotals, spendCentsOf, totalsOf } from "./flows.ts";
import { shortFees } from "./fee-short.ts";
import { moneyIn } from "./money-in.ts";
import { splitShareIds } from "../behaviour/split.ts";
import { pooledIbans } from "../payer-role.ts";
import { netPersons } from "./person-netting.ts";
import type { DayRange } from "./period.ts";
import { type ExplainedTx, explainStatements, type StatementBill, type StatementState } from "./statement-explain.ts";

/**
 * A transaction with everything the reports need precomputed once. `category` is the stored one, except on a refund
 * whose payments are in another category: it counts in theirs (`moneyIn`), and on a payment that arrived short, whose
 * fee is in `fees` while the row stays a transfer (`shortFees`).
 */
export interface AnalysisTx extends Transaction {
  day: number;
  month: number;
  weekday: number;
  kind: CategoryKind;
  group: string;
  flows: Flows;
  /** consumption + debt: what category and trend charts show. A debt paid from a savings account is in it, though its `flows` are zero (`spendCentsOf`). */
  spend: number;
  /** Cents of this purchase that came back later: a shop refund, a person paying back, friends' shares (see `moneyIn`). */
  refunded: number;
}

/**
 * Net of refunds, one helper per base. `netPurchase`: what a purchase cost in the end, its consumption less what came
 * back, never below zero.
 */
export function netPurchase(t: Pick<AnalysisTx, "flows" | "refunded">): number {
  return Math.max(0, t.flows.consumption - t.refunded);
}

/** A MobilePay or Pivo payment to a person: never food, whatever category it was given. */
export const paidToPerson = (t: AnalysisTx): boolean => isMobilePay(t) && !t.mcc && !hasPayeeForm(fold(t.counterparty ?? ""));

/** What a row of spending (consumption + debt) cost in the end, less what came back, never below zero. */
export function netSpend(t: Pick<AnalysisTx, "spend" | "refunded">): number {
  return Math.max(0, t.spend - t.refunded);
}

/**
 * What the app recorded of the history it asked one account's bank for (`account_history`): the first day asked, the
 * oldest row the bank sent (null when it sent none), and how it was asked. The same account may come twice, once from
 * each member who linked it. `coverage` reads it.
 */
export interface AccountHistory {
  accountId: string;
  askedFrom: IsoDate;
  firstRowDay: IsoDate | null;
  source: "default" | "longest" | "csv";
}

/**
 * Built once per data change (the server caches it) and shared by the
 * dashboard and every report, so a request only filters and sums.
 */
export interface AnalysisContext {
  today: IsoDate;
  todayDay: number;
  /** First booking date in the history, or null when there is none. */
  dataFrom: IsoDate | null;
  accounts: readonly Account[];
  /** Sorted by day ascending. */
  txs: readonly AnalysisTx[];
  /** Money in that takes a payment back (`moneyIn`): the returning row's id to the payment whose category it lowers. */
  returns: ReadonlyMap<string, string>;
  /** The rows of money from a person that settled payments to the same person (`netPersons`): they moved to Maksut yksityishenkilöille, and the split guess still reads them as money from a person. */
  netted: ReadonlySet<string>;
  /** The accounts many unrelated senders pay from (`pooledIbans`): their rows are told apart by name. The one set every payer key of the context reads. */
  pooled: ReadonlySet<string>;
  recurring: readonly RecurringSeries[];
  /**
   * The rows read off card statements, as spending on their own days (`statement-explain.ts`). They are in none of `txs`,
   * `returns` or `recurring`: only `spendRows`, which the sums of spending by category and month read, adds them.
   */
  explained: readonly ExplainedTx[];
  /** What the rows of each bill that is read leave of its `spend`, by the bill's id. `txs` keeps the bill whole: `loweredRows` and `spendRows` apply this. */
  lowered: ReadonlyMap<string, number>;
  /** The bank fee of each payment that arrived short, by the payment's id (`shortFees`): the one answer, which the lists read in SQL follow too. */
  fees: ReadonlyMap<string, number>;
  /** The loan payment accounts of the view (`loanPaymentAccounts`). */
  paymentAccounts: ReadonlySet<string>;
  /** The loan accounts of the view: accounts typed loan that are no payment account. Their rows mirror payments counted on the paying account and have no flows; a sum read in SQL leaves them out. */
  loanAccounts: ReadonlySet<string>;
  /** The year's flow of each account whose rows show a loan payment account's pattern, whether or not its balance is known (`flagLoanPayment`). */
  paymentFlow: ReadonlyMap<string, number>;
  /** Whether the rows of each bill that has some are read, by the bill's id; a bill not in the view has no entry. */
  statements: ReadonlyMap<string, StatementState>;
  /** Per account of the view that has rows in another currency: how many and the newest day. Those rows are in no sum; the day walk reads them (`balanceWalk`). */
  foreignRows: readonly ForeignDay[];
  /** What was recorded of the history asked for each account of the view; an account linked before the record has none. */
  history: readonly AccountHistory[];
  /** Transaction ids in active subscriptions/bills (fixed costs). */
  fixedIds: ReadonlySet<string>;
  /** Transaction ids in habit series. */
  habitIds: ReadonlySet<string>;
  /**
   * Set when an account is cut by who paid: the same context over the rows cut by the stable part, whose series the
   * three fields above are. A series' rows are looked up here (`standingOf`), not in `txs`, where a row can be missing.
   */
  standing?: AnalysisContext;
  /** What a build's extension tells of single rows a level under their category, by row id (`row-parts.ts`); the shared build has none. */
  rowParts?: ReadonlyMap<string, RowParts>;
  /** The trade register's answers for the merchants the view's lookups asked about, by merchant name (`FinanceRepo.industryCodes`). Absent when the build has none. */
  industries?: ReadonlyMap<string, RegisterAnswer>;
  /** The colours of the categories (`categoryTints`) as the build's fixed basis ranks them, so a category keeps its colour in every view. Absent: the view's own rows rank them. */
  tints?: Map<string, number>;
}

/** A row of a loan payment account as the household's books read it: money in is a transfer with its leg, the bank's instalment out is a loan payment. A row the user decided stays. */
function loanPaymentRow(t: Transaction, paying: ReturnType<typeof loanPaymentAccounts>): Transaction {
  if (t.categorySource === "user") return t;
  if (paying.legs.has(t.id)) return { ...t, category: "transfer", categorySource: "transfer", isTransfer: true };
  if (paying.ids.has(t.accountId) && t.amountCents < 0 && (t.categorySource === "default" || t.categorySource === "fallback")) return { ...t, category: "loans", categorySource: "rule" };
  return t;
}

/** The context to look up the rows of a series (and read what is ahead) in: the stable cut when there is one. */
export const standingOf = <C extends Pick<AnalysisContext, "txs" | "standing">>(ctx: C): C | AnalysisContext => ctx.standing ?? ctx;

const byIdOf = new WeakMap<readonly AnalysisTx[], ReadonlyMap<string, AnalysisTx>>();

/** The rows of `standingOf(ctx)` by id, built once per row list: the loans, the fixed costs and a home's charges look up series rows on every report. */
export function standingById(ctx: Pick<AnalysisContext, "txs" | "standing">): ReadonlyMap<string, AnalysisTx> {
  const { txs } = standingOf(ctx);
  let byId = byIdOf.get(txs);
  if (!byId) byIdOf.set(txs, (byId = new Map(txs.map((t) => [t.id, t]))));
  return byId;
}

/**
 * `standing`: the same rows cut once for each series instead of row by row by who paid, given only when a pool is cut by
 * who paid. What is ahead (the series, their next day, the fixed costs) then keeps the stable cut: a series is cut by who
 * paid its recent rows (`standingCut`), as the past cuts them, and by the weights where the trace says nothing.
 */
export function createContext(transactions: readonly Transaction[], accounts: readonly Account[], today: IsoDate, standing?: readonly Transaction[], foreignRows: readonly ForeignDay[] = [], history: readonly AccountHistory[] = [], statements: readonly StatementBill[] = []): AnalysisContext {
  return drain(contextSteps(transactions, accounts, today, standing, foreignRows, history, statements));
}

/** Runs the stages of a build in one go. */
function drain<T>(steps: Generator<void, T, void>): T {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * The same context for a caller that must not hold the event loop for the whole build: `pause` is awaited between the
 * stages. A long history takes seconds to build, and a server serves every household member from one thread.
 */
export async function createContextPausing(pause: () => Promise<void>, ...args: Parameters<typeof createContext>): Promise<AnalysisContext> {
  const steps = contextSteps(...args);
  let step = steps.next();
  while (!step.done) {
    await pause();
    step = steps.next();
  }
  return step.value;
}

function* contextSteps(transactions: readonly Transaction[], accounts: readonly Account[], today: IsoDate, standing?: readonly Transaction[], foreignRows: readonly ForeignDay[] = [], history: readonly AccountHistory[] = [], statements: readonly StatementBill[] = []): Generator<void, AnalysisContext, void> {
  const cut = standing && (yield* contextSteps(standing, accounts, today));
  const savingsIds = new Set(accounts.filter((a) => a.type === "savings").map((a) => a.id));
  // a loan payment account is no loan account: its transfers in are the household's own and its instalments out are the loan's payments
  const paying = loanPaymentAccounts(accounts, transactions, today);
  yield;
  const loanIds = new Set(accounts.filter((a) => a.type === "loan" && !paying.ids.has(a.id)).map((a) => a.id));
  // a payment that arrived short has its bank fee in the view as spending, under Pankkikulut, where both legs are in it
  const fees = shortFees(transactions, accounts);
  yield;
  const txs = transactions
    .map((t) => loanPaymentRow(t, paying))
    .map((t): AnalysisTx => {
      const fee = fees.get(t.id) ?? 0;
      const category = getCategory(fee > 0 ? "fees" : t.category);
      const flows = flowsOf(t, savingsIds, loanIds, fee);
      return {
        ...t,
        ...(fee > 0 ? { category: category.id } : {}),
        day: dayNumber(t.bookingDate),
        month: monthIndex(t.bookingDate),
        weekday: weekdayOf(t.bookingDate),
        kind: category.kind,
        group: category.group,
        flows,
        spend: spendCentsOf(t, flows, savingsIds, loanIds),
        refunded: 0,
      };
    })
    .sort((a, b) => a.day - b.day);
  yield;
  // money in on a spending category: a refund lowers the category of the payments it takes back (or the one the user
  // put it in), the rest is income
  const byId = new Map(txs.map((t) => [t.id, t]));
  const ownIbans = new Set(accounts.map((a) => normalizeIban(a.iban)).filter((x): x is string => !!x));
  const returns = new Map<string, string>();
  const lower = (id: string, refund: readonly (readonly [paymentId: string, cents: number])[]) => {
    const t = byId.get(id)!;
    // a refund by the user's word alone takes back no payment and stays in the category it was put in
    if (!refund.length) return;
    const first = byId.get(refund[0]![0])!;
    // a row of money from a person was income until now, whatever category it has
    if (first.category !== t.category || t.flows.income !== 0) {
      Object.assign(t, { category: first.category, kind: first.kind, group: first.group });
      t.flows = flowsOf(t, savingsIds, loanIds);
      t.spend = spendCentsOf(t, t.flows, savingsIds, loanIds);
    }
    for (const [paymentId, cents] of refund) byId.get(paymentId)!.refunded += cents;
    returns.set(id, first.id);
  };
  for (const [id, refund] of moneyIn(txs, ownIbans, today)) {
    if (refund) {
      lower(id, refund);
      continue;
    }
    const t = byId.get(id)!;
    t.flows = incomeOf(t.amountCents);
    t.spend = 0;
  }
  // money from a person nets against what was sent to the same person in its month: after the refunds, which it never
  // takes, and leaving the friends' shares that the split guess asks about
  const netted = new Set<string>();
  const pooled = pooledIbans(txs);
  for (const [id, netting] of netPersons(txs, pooled, () => splitShareIds({ today, txs, returns, netted, pooled }))) {
    netted.add(id);
    lower(id, netting);
    // a month that sent less than came in keeps the rest as income
    const t = byId.get(id)!;
    const rest = t.amountCents - netting.reduce((sum, [, cents]) => sum + cents, 0);
    if (rest > 0) {
      t.flows = { ...t.flows, income: rest, consumption: t.flows.consumption + rest };
      t.spend += rest;
    }
  }
  yield;

  const recurring = cut ? cut.recurring : yield* recurringSteps(txs, today, accounts);
  const fixedIds = new Set<string>();
  const habitIds = new Set<string>();
  for (const s of cut ? [] : recurring) {
    const target = s.kind === "subscription" || s.kind === "bill" ? fixedIds : s.kind === "habit" ? habitIds : null;
    if (target) for (const id of s.transactionIds) target.add(id);
    // a payment from another account that settled a bill is a fixed cost too
    for (const paid of s.settled ?? []) fixedIds.add(paid.id);
  }

  yield;
  // after the series and the returns: a statement row is in none of them
  const { entries: explained, states, lowered } = explainStatements(txs, accounts, statements);

  return {
    today, todayDay: dayNumber(today), fees, paymentAccounts: paying.ids, loanAccounts: loanIds, paymentFlow: paying.flow, dataFrom: txs[0]?.bookingDate ?? null, accounts, txs, returns, netted, pooled, recurring, explained, lowered, statements: states, foreignRows, history,
    fixedIds: cut?.fixedIds ?? fixedIds, habitIds: cut?.habitIds ?? habitIds, ...(cut ? { standing: cut } : {}),
  };
}

/** The series of the rows, with the bills that a payment from another account or under another payee name settled: the one place that does it. */
function recurringOf(txs: readonly AnalysisTx[], today: IsoDate, accounts: readonly Account[]): RecurringSeries[] {
  return drain(recurringSteps(txs, today, accounts));
}

function* recurringSteps(txs: readonly AnalysisTx[], today: IsoDate, accounts: readonly Account[]): Generator<void, RecurringSeries[], void> {
  const detected = detectRecurring(txs, today);
  yield;
  const settled = settlePaidElsewhere(detected, txs, today, accounts);
  yield;
  return withContracts(settled, txs, today);
}

/** Bank exports start on a weekday with bookings: a history from the 3rd still covers a month from the 1st. */
export const COVER_SLACK_DAYS = 3;

/** Does the history reach back to `from`? */
export function historyCovers(ctx: Pick<AnalysisContext, "dataFrom">, from: IsoDate): boolean {
  return ctx.dataFrom !== null && dayNumber(ctx.dataFrom) <= dayNumber(from) + COVER_SLACK_DAYS;
}

const pastRecurring = new WeakMap<AnalysisContext, Map<IsoDate, readonly RecurringSeries[]>>();

/**
 * Recurring series as they looked on `date`: what was active, what had
 * changed price. A past period is judged by its own end, not by today.
 * Cached per context, so a dashboard and its reports detect once.
 */
export function recurringAt(ctx: AnalysisContext, date: IsoDate): readonly RecurringSeries[] {
  if (date >= ctx.today) return ctx.recurring;
  let cache = pastRecurring.get(ctx);
  if (!cache) pastRecurring.set(ctx, (cache = new Map()));
  let found = cache.get(date);
  if (!found) {
    found = recurringOf(standingOf(ctx).txs.filter((t) => t.bookingDate <= date), date, ctx.accounts);
    if (cache.size > 16) cache.delete(cache.keys().next().value!);
    cache.set(date, found);
  }
  return found;
}

export function inDays(ctx: AnalysisContext, r: DayRange): AnalysisTx[] {
  // txs are sorted, so binary search the start and walk to the end
  const list = ctx.txs;
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid]!.day < r.fromDay) lo = mid + 1;
    else hi = mid;
  }
  const out: AnalysisTx[] = [];
  for (let i = lo; i < list.length && list[i]!.day <= r.toDay; i++) out.push(list[i]!);
  return out;
}

/** `rows` with each card bill whose statement rows are read at what they leave of it: the same objects when the context has none. */
export function loweredRows<T extends AnalysisTx>(ctx: Pick<AnalysisContext, "lowered">, rows: readonly T[]): T[] {
  // the bill's `spend` falls by what its rows explain, and so does its debt service: the rows bring the purchases on their own days
  const lowerFlows = (t: T, spend: number): Flows => ({ ...t.flows, debt: t.flows.debt - (t.spend - spend) });
  return ctx.lowered.size ? rows.map((t) => (ctx.lowered.has(t.id) ? { ...t, spend: ctx.lowered.get(t.id)!, flows: lowerFlows(t, ctx.lowered.get(t.id)!) } : t)) : [...rows];
}

/**
 * The rows of a range for the sums of spending by category and month: `inDays` with the card bills at what their
 * statement rows leave of them, and the statement rows of the range. The statement rows have no flows (the bill carries
 * the cash), so a sum of flows reads `inDays`; a sum of `spend` that is to show what a bill paid for reads this. Every
 * other reader of `spend` sees the bill whole, as before there were statements. A context with no statement rows gives
 * the rows of `inDays`.
 */
export function spendRows(ctx: AnalysisContext, r: DayRange): AnalysisTx[] {
  const rows = loweredRows(ctx, inDays(ctx, r));
  const extra = ctx.explained.filter((t) => t.day >= r.fromDay && t.day <= r.toDay);
  return extra.length ? [...rows, ...extra].sort((a, b) => a.day - b.day) : rows;
}

/**
 * The totals of a range as they stand beside the categories: the same rows as `spendRows`, so the spending total is the
 * sum of its categories (more when a row has none), except for a debt paid from a savings account: it is in its category
 * (`spend`) and in no flow, since Tulos counts it once, as saved. Income, savings and credit are cash and come out as in
 * `inDays`; spending follows the purchase day of a statement row and the booking day of what a bill leaves.
 */
export function spendTotals(ctx: AnalysisContext, r: DayRange): PeriodTotals {
  return totalsOf(spendRows(ctx, r).map((t) => t.flows));
}
