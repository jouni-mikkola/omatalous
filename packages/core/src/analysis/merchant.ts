// Decision: has this payee's price risen, and what did the household pay it over the whole history
import { addMonths, monthOf } from "../dates.ts";
import { MONTHLY_PAYEE_MONTHS } from "../thresholds.ts";
import type { IsoDate } from "../types.ts";
import { type AnalysisContext, type AnalysisTx, spendRows } from "./context.ts";
import { toDayRange } from "./period.ts";

/** One row of spending at a payee: its day and what it cost (a refund is negative). */
export interface PayeeRow {
  date: IsoDate;
  cents: number;
}

/**
 * The spending rows of every payee over a range, oldest first: the rows the explorer, Kategoriat and Tapahtumat add up
 * (`spendRows`, by the name Tapahtumat filters on), so a payee's figure here is its figure there.
 */
export function payeeRows(ctx: AnalysisContext, range: { from: IsoDate; to: IsoDate }, centsOf: (t: AnalysisTx) => number = (t) => t.spend): Map<string, PayeeRow[]> {
  const byPayee = new Map<string, PayeeRow[]>();
  for (const t of spendRows(ctx, toDayRange(range))) {
    const cents = centsOf(t);
    if (!cents) continue;
    const rows = byPayee.get(t.merchant) ?? byPayee.set(t.merchant, []).get(t.merchant)!;
    rows.push({ date: t.bookingDate, cents });
  }
  return byPayee;
}

/** A price a payee charged and the day it first charged it. */
interface PayeeStep {
  date: IsoDate;
  cents: number;
}

/** A payee paid once a month: the months of the run and each price in it, oldest first. */
interface MonthlyRun {
  months: number;
  steps: PayeeStep[];
}

/**
 * Whether the payee is paid once a month and has not stopped: the rows (oldest first) end in the month of `today` or the
 * one before, and the months back from the newest each hold exactly one purchase, at least `MONTHLY_PAYEE_MONTHS` of them. The
 * steps are the prices of that run, a new one wherever the amount changes. Null for any other payee. The year cards
 * (Toistuvat maksut) and the payee page read this one definition.
 */
export function monthlyRun(rows: readonly PayeeRow[], today: IsoDate): MonthlyRun | null {
  const bought = rows.filter((r) => r.cents > 0);
  const last = bought.at(-1);
  if (!last || monthOf(last.date) < addMonths(monthOf(today), -1)) return null;
  const byMonth = new Map<string, PayeeRow[]>();
  for (const r of bought) (byMonth.get(monthOf(r.date)) ?? byMonth.set(monthOf(r.date), []).get(monthOf(r.date))!).push(r);
  const run: PayeeRow[] = [];
  for (let m = monthOf(last.date); byMonth.get(m)?.length === 1; m = addMonths(m, -1)) run.unshift(byMonth.get(m)![0]!);
  if (run.length < MONTHLY_PAYEE_MONTHS) return null;
  const steps: PayeeStep[] = [];
  for (const r of run) if (steps.at(-1)?.cents !== r.cents) steps.push({ date: r.date, cents: r.cents });
  return { months: run.length, steps };
}

export interface MerchantPage {
  merchant: string;
  /** The category that holds most of the payee's spending. */
  category: string;
  firstDate: IsoDate;
  lastDate: IsoDate;
  /** The year of `today`: the figures of this year are of it. */
  year: number;
  yearCents: number;
  yearCount: number;
  /** The largest single row over the whole history. */
  largest: PayeeRow;
  /** Every month from the first row's to the month of `today`, with what was paid and how many times; a month with nothing is a zero. */
  months: { month: string; cents: number; count: number }[];
  /** Every row, oldest first: the dots of the purchases view. */
  rows: PayeeRow[];
  /** Set for a payee paid once a month. */
  monthly: MonthlyRun | null;
}

/**
 * The page of one payee: its spending over the whole history, month by month and row by row, with this year's sum and
 * count, its largest row and its first. Null when the payee has no spending row. The rows are `payeeRows`, so the sum of
 * a month equals the payee's line in the explorer for that month, to the cent.
 */
export function merchantPage(ctx: AnalysisContext, merchant: string): MerchantPage | null {
  const rows = payeeRows(ctx, { from: "1970-01-01", to: ctx.today }).get(merchant);
  if (!rows) return null;
  const year = Number(ctx.today.slice(0, 4));
  const byCategory = new Map<string, number>();
  for (const t of ctx.txs) if (t.merchant === merchant && t.spend) byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + t.spend);
  const category = [...byCategory].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "other";
  const sums = new Map<string, { cents: number; count: number }>();
  for (const r of rows) {
    const s = sums.get(monthOf(r.date)) ?? sums.set(monthOf(r.date), { cents: 0, count: 0 }).get(monthOf(r.date))!;
    s.cents += r.cents;
    s.count += 1;
  }
  const months: MerchantPage["months"] = [];
  const end = monthOf(ctx.today);
  for (let m = monthOf(rows[0]!.date); m <= end; m = addMonths(m, 1)) months.push({ month: m, cents: sums.get(m)?.cents ?? 0, count: sums.get(m)?.count ?? 0 });
  const thisYear = rows.filter((r) => r.date.startsWith(`${year}-`));
  return {
    merchant,
    category,
    firstDate: rows[0]!.date,
    lastDate: rows.at(-1)!.date,
    year,
    yearCents: thisYear.reduce((s, r) => s + r.cents, 0),
    yearCount: thisYear.length,
    largest: rows.reduce((a, b) => (b.cents > a.cents ? b : a)),
    months,
    rows,
    monthly: monthlyRun(rows, ctx.today),
  };
}
