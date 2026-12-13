// Decision: what the checking accounts held each day of the last 90 days and what they will hold through the next pay, with the pays and bills as marks
import { dayNumber, fromDayNumber } from "../dates.ts";
import type { BalanceInput, IsoDate } from "../types.ts";
import { balanceWalk } from "./balance-walk.ts";
import type { AnalysisContext } from "./context.ts";
import { isEarnedIncome, isPayCategory } from "./income.ts";
import { transferAllocations } from "../pairing.ts";
import { AHEAD_DAYS, TIMELINE_DAYS, TIMELINE_ROWS } from "../thresholds.ts";

/** A coming row: a pay, a bill or a payment, dated, money in positive. */
export interface ComingMove {
  date: IsoDate;
  name: string;
  cents: number | null;
  source: string;
  category: string | null;
  /** Only a payment to this specific connected card can reduce its debt. */
  cardId?: string;
}

interface TimelineRow {
  name: string;
  /** Money in is positive. null on a coming pay whose sum is not known. */
  cents: number | null;
}

interface TimelineDay {
  date: IsoDate;
  /** The balance at the end of the day: walked back from the banks' balances in the past; today's is the banks' balance as it is, and the days after are expected, with the rows still due today in them. */
  cents: number;
  /** The same day less what the credit cards owe: walked from the cards' balances in the past, then reduced as each bill is paid. null where a card's balance is not known yet, and on every day without a card. */
  withCardCents: number | null;
  /** After today: the balance is an expectation. */
  forecast: boolean;
  /** After today: the balance when the everyday spending is at the high end and at the low end of its range (a quartile of the base months), as [lower, upper]; null in the past and where the range is not known. */
  rangeCents: [number, number] | null;
  /** A pay is booked (or expected) on the day. */
  pay: boolean;
  /** A subscription or bill is booked (or expected) on the day. */
  bill: boolean;
  /** The day's largest rows, by size. */
  rows: TimelineRow[];
  /** The rows after the named ones. */
  more: { count: number; cents: number };
}

/**
 * The checking accounts' balance as one line a day: the banks' balances walked back over the booked rows (`balanceWalk`)
 * and, after today, the same start moved by the coming rows on their dates and the everyday spending of a day (the one rate
 * of the running month, `AheadData.everydayPerDayCents`, without one-offs and fixed bills, which stand on their own dates). `days` runs oldest first
 * from the first day every account's balance is known (at most 90 days back) to the next pay or the end of the forecast.
 */
export interface BalanceTimeline {
  days: TimelineDay[];
  /** The earliest low through the last day drawn, starting tomorrow when a row is still due today. */
  low: TimelineLow | null;
  /** The same search on the balance after card debt. A payment can put the two lows on different days. */
  cardLow: TimelineLow | null;
}

type TimelineLow = Pick<TimelineDay, "date" | "cents" | "withCardCents" | "rangeCents"> & {
  /** A pay is expected on the line and this low comes before it. */
  beforePay: boolean;
  /** From the current level through this low, including rows due today. Exclude bills already reserved in the card view. */
  paymentsCents: number;
  everydayCents: number;
  incomingCents: number;
  missingIncome: boolean;
  /** First negative day in this view. */
  negativeOn: IsoDate | null;
};

interface DayRows {
  rows: TimelineRow[];
  pay: boolean;
  bill: boolean;
}

function flagsOf(entry: DayRows | undefined): Pick<TimelineDay, "pay" | "bill" | "rows" | "more"> {
  const sorted = [...(entry?.rows ?? [])].sort((a, b) => Math.abs(b.cents ?? 0) - Math.abs(a.cents ?? 0));
  const rest = sorted.slice(TIMELINE_ROWS);
  return { pay: entry?.pay ?? false, bill: entry?.bill ?? false, rows: sorted.slice(0, TIMELINE_ROWS), more: { count: rest.length, cents: rest.reduce((sum, r) => sum + (r.cents ?? 0), 0) } };
}

/**
 * `counted` are the balances of the checking accounts the window counts, `cards` those of the credit cards, `coming` the rows from today (Tulossa's 30 days and
 * the second payday period's rows) and `until` the last day drawn (at least `AHEAD_DAYS` after today). null without a known
 * balance on every counted account or without a day before today. With `endsAt` (the newest row's day when the data stops
 * before the running month) the line is the past only: it ends on that day as today would, with no days ahead and no low.
 */
export function buildBalanceTimeline(ctx: AnalysisContext, counted: readonly BalanceInput[], cards: readonly BalanceInput[], coming: readonly ComingMove[], everydayPerDayCents: number, until: IsoDate, endsAt?: IsoDate, everydayRange?: { lowCents: number; highCents: number }): BalanceTimeline | null {
  const walks = counted.map((b) => balanceWalk(ctx, b));
  if (walks.length === 0 || walks.some((w) => w === null)) return null;
  const today = endsAt ? dayNumber(endsAt) : ctx.todayDay;
  const last = endsAt ? today : Math.max(today + AHEAD_DAYS, dayNumber(until));
  const sum = (day: number): number | null => {
    let total = 0;
    for (const w of walks) {
      const cents = w!.at(day);
      if (cents === null) return null;
      total += cents;
    }
    return total;
  };
  // the longest run of known days that ends today
  const past: { day: number; cents: number }[] = [];
  for (let day = today; day >= today - TIMELINE_DAYS; day--) {
    const cents = sum(day);
    if (cents === null) break;
    past.unshift({ day, cents });
  }
  if (past.length < 2) return null;

  const cardWalks = cards.map((b) => balanceWalk(ctx, b));
  // Walk the actual debt separately for each card. An overpayment on one
  // cannot settle another and a payment made today affects only the forecast.
  const paid = new Map<string, number>();
  const owedOn = (day: number): number | null => {
    if (cardWalks.length === 0) return null;
    let owed = 0;
    for (const [i, w] of cardWalks.entries()) {
      const cents = w?.at(Math.min(day, today)) ?? null;
      if (cents === null) return null;
      owed += Math.max(0, -cents - (paid.get(cards[i]!.id) ?? 0));
    }
    return owed;
  };
  const less = (cents: number, day: number): number | null => {
    const owed = owedOn(day);
    return owed === null ? null : cents - owed;
  };

  const ids = new Set(counted.map((b) => b.id));
  const rowsOf = new Map<number, DayRows>();
  const dayOf = (day: number) => {
    const found = rowsOf.get(day) ?? { rows: [], pay: false, bill: false };
    rowsOf.set(day, found);
    return found;
  };
  // a transfer from one counted account to another moves nothing in the sum the line draws, so neither leg is a row of the day
  const legs = new Set<string>();
  // the settled legs pair again among themselves, as `householdAllocations` does
  const moved = ctx.txs.filter((t) => t.isTransfer && t.status === "booked" && ids.has(t.accountId)).map((t) => (t.categorySource === "transfer" ? { ...t, categorySource: "default" as const } : t));
  const accountOf = new Map(moved.map((t) => [t.id, t.accountId]));
  for (const [id, parts] of transferAllocations(moved, ctx.accounts).allocations) {
    if (ids.has(accountOf.get(id) ?? "") && parts.every((p) => ids.has(accountOf.get(p.partnerId) ?? ""))) legs.add(id);
  }
  for (const t of ctx.txs) {
    if (t.status !== "booked" || !ids.has(t.accountId) || t.day < past[0]!.day || t.day > today || legs.has(t.id)) continue;
    const entry = dayOf(t.day);
    entry.rows.push({ name: t.merchant, cents: t.amountCents });
    if (isEarnedIncome(t)) entry.pay = true;
    else if (ctx.fixedIds.has(t.id)) entry.bill = true;
  }
  const bills = new Map<number, { card: string; cents: number }[]>();
  for (const r of coming) {
    const day = dayNumber(r.date);
    if (day < today || day > last) continue;
    if (r.cardId && r.cents !== null && r.cents < 0) bills.set(day, [...(bills.get(day) ?? []), { card: r.cardId, cents: -r.cents }]);
    const entry = dayOf(day);
    // a row due today is not booked: today's list holds booked rows only (the level below takes the due ones), the day keeps its marks
    if (day > today) entry.rows.push({ name: r.name, cents: r.cents });
    if (r.source !== "income") entry.bill = true;
    else if (isPayCategory(r.category)) entry.pay = true;
  }

  const days: TimelineDay[] = past.map(({ day, cents }) => ({ date: fromDayNumber(day), cents, withCardCents: less(cents, day), forecast: false, rangeCents: null, ...flagsOf(rowsOf.get(day)) }));
  // a row due today and not booked yet (a pay, a bill) is not in the bank's balance: today's point is that balance, the days after hold the row
  const dueToday = coming.filter((r) => dayNumber(r.date) === today).reduce((total, r) => total + (r.cents ?? 0), 0);
  function settle(day: number) {
    for (const bill of bills.get(day) ?? []) paid.set(bill.card, (paid.get(bill.card) ?? 0) + bill.cents);
  }
  settle(today);
  let level = past.at(-1)!.cents + dueToday;
  // the same walk at the high and at the low end of the everyday spending: what the line may be, not what it will be
  let worst = level;
  let best = level;
  for (let day = today + 1; day <= last; day++) {
    settle(day);
    const entry = rowsOf.get(day);
    const rows = entry?.rows.reduce((total, r) => total + (r.cents ?? 0), 0) ?? 0;
    level += rows - everydayPerDayCents;
    worst += rows - (everydayRange?.highCents ?? everydayPerDayCents);
    best += rows - (everydayRange?.lowCents ?? everydayPerDayCents);
    const rangeCents: [number, number] | null = everydayRange ? [Math.min(Math.round(worst), Math.round(level)), Math.max(Math.round(best), Math.round(level))] : null;
    days.push({ date: fromDayNumber(day), cents: Math.round(level), withCardCents: less(Math.round(level), day), forecast: true, rangeCents, ...flagsOf(entry) });
  }
  if (endsAt) return { days, low: null, cardLow: null };
  // Today's point is the bank balance, before any outstanding payments.
  // Stop at the next pay, including bills and unknown income on that day.
  const from = coming.some((r) => dayNumber(r.date) === today) ? today + 1 : today;
  const end = days.findIndex((d) => d.forecast && d.pay);
  const drawn = end >= 0 ? days.slice(0, end + 1) : days;
  const ahead = drawn.filter((d) => dayNumber(d.date) >= from);
  function lowest(field: "cents" | "withCardCents"): TimelineLow | null {
    if (ahead.some((d) => d[field] === null)) return null;
    const low = ahead.reduce((a, b) => b[field]! < a[field]! ? b : a);
    // The full list includes rows folded into "more" on a busy day.
    let incomingCents = 0;
    let payments = 0;
    let missingIncome = false;
    for (const move of coming) {
      if (dayNumber(move.date) < today || move.date > low.date) continue;
      if (move.cents === null) missingIncome = true;
      else if (move.cents > 0) incomingCents += move.cents;
      else payments -= move.cents;
    }
    const start = days[past.length - 1]!;
    const everydayCents = start.cents + incomingCents - payments - low.cents;
    // On the card line only the amount above the debt changes the balance:
    // account outflow less the reduction in the reserved debt.
    const paymentsCents = start[field]! + incomingCents - everydayCents - low[field]!;
    return {
      date: low.date, cents: low.cents, withCardCents: low.withCardCents, rangeCents: low.rangeCents,
      beforePay: end >= 0 && low !== days[end], paymentsCents, everydayCents, incomingCents, missingIncome,
      negativeOn: ahead.find((d) => d[field]! < 0)?.date ?? null,
    };
  }
  return { days: drawn, low: lowest("cents"), cardLow: lowest("withCardCents") };
}
