// Decision: what the year's spending consisted of: which purchases were the biggest and which payments came every month
import type { AnalysisContext } from "../analysis/context.ts";
import { monthlyRun, type PayeeRow, payeeRows } from "../analysis/merchant.ts";
import type { DateRange } from "../analysis/period.ts";
import { YEAR_CARD_ROWS } from "../thresholds.ts";
import type { IsoDate } from "../types.ts";

interface YearPurchase {
  merchant: string;
  date: IsoDate;
  cents: number;
}

interface MonthlyPayee {
  name: string;
  /** The months in a row the payee was paid once each, the newest at the end of the range. */
  months: number;
  /** The first price of the run inside the range, and the price now (the same when it did not change). */
  first: { date: IsoDate; cents: number };
  now: { date: IsoDate; cents: number };
}

export interface YearFactsReport {
  from: IsoDate;
  to: IsoDate;
  /** What the range's consumption comes to, refunds off: the payees' `cents` and `peopleCents` add up to it. */
  consumptionCents: number;
  /** What went to private persons (category p2p). They are no merchants, so no payee, purchase or monthly payment names them. */
  peopleCents: number;
  /** The largest single purchases, newest first among equals. */
  largest: YearPurchase[];
  /** The payees paid once a month up to the end of the range (`monthlyRun`), largest price now first. */
  monthly: MonthlyPayee[];
  /** What their prices now add up to, per month. */
  monthlyNowCents: number;
}

/**
 * The year as facts about its payees, on consumption only (goods and services net of refunds; debt service and saving
 * are no purchase): the rows are `payeeRows` of the payee page and the explorer, with the consumption flow of the row as
 * its cents. A payee's figures here are its figures there, and the monthly payees are `monthlyRun`'s, so the payee page
 * and the year card say the same of a payee.
 */
export function yearFactsReport(ctx: AnalysisContext, range: DateRange): YearFactsReport {
  const byPayee = payeeRows(ctx, range, (t) => (t.category === "p2p" ? 0 : t.flows.consumption));
  const peopleCents = [...payeeRows(ctx, range, (t) => (t.category === "p2p" ? t.flows.consumption : 0)).values()].reduce((sum, rows) => sum + rows.reduce((s, r) => s + r.cents, 0), 0);
  const cents = (rows: readonly PayeeRow[]) => rows.reduce((sum, r) => sum + r.cents, 0);
  const payees = [...byPayee].map(([name, rows]) => ({ name, rows, count: rows.filter((r) => r.cents > 0).length }));
  const bought = payees.filter((p) => p.count > 0);
  const largest = bought
    .flatMap((p) => p.rows.filter((r) => r.cents > 0).map((r) => ({ merchant: p.name, ...r })))
    .sort((a, b) => b.cents - a.cents || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) || a.merchant.localeCompare(b.merchant))
    .slice(0, YEAR_CARD_ROWS);
  const monthly = bought
    .flatMap((p) => {
      const run = monthlyRun(p.rows, range.to);
      return run ? [{ name: p.name, months: run.months, first: run.steps[0]!, now: run.steps.at(-1)! }] : [];
    })
    .sort((a, b) => b.now.cents - a.now.cents || a.name.localeCompare(b.name));
  return {
    from: range.from,
    to: range.to,
    consumptionCents: payees.reduce((sum, p) => sum + cents(p.rows), 0) + peopleCents,
    peopleCents,
    largest,
    monthly,
    monthlyNowCents: cents(monthly.map((m) => m.now)),
  };
}
