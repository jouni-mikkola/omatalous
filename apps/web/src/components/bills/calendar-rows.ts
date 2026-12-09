// Decision: which month of the bill calendar Laskut opens on, and which months its picture draws
import type { ReportsData } from "../../types.ts";
import type { Item } from "./items.ts";

export type Calendar = ReportsData["billCalendar"];
export type CalMonth = Calendar["months"][number];
export type CalBill = CalMonth["rows"][number];

/**
 * The months the chart draws and the run of months with no bill at all (`wholeBillsCents` 0) after the last month that has one, which it
 * leaves out and the page says in one line. An empty month between two drawn ones stays, so the time axis has no gap. The running
 * month stays whatever it holds.
 */
export function monthsWithBills(calendar: Calendar): { drawn: CalMonth[]; empty: string[] } {
  let end = calendar.months.length;
  while (end > 1 && calendar.months[end - 1]!.wholeBillsCents === 0) end--;
  return { drawn: calendar.months.slice(0, end), empty: calendar.months.slice(end).map((m) => m.month) };
}

/**
 * A month with nothing left to come: no bill to pay, no pay, no saving, and so nothing after the bills to tell. A month with a sum
 * that is not known (`afterCents` null) is not this: it says so.
 */
export const nothingToCome = (m: CalMonth) => m.afterCents === 0 && m.billsCents === 0 && m.incomeCents === 0 && m.savingCents === 0;

/**
 * The bills that did not come: no row of the calendar (core forecasts only what is active and not late) but still live until
 * the payments say they ended.
 */
function lateItems(calendar: Calendar, items: readonly Item[]): Item[] {
  const inCalendar = new Set(calendar.months.flatMap((m) => m.rows.map((r) => r.seriesId)));
  return items.filter((i) => i.series && !i.ended && !inCalendar.has(i.series.id) && (i.missed !== null || i.series.overdue));
}

/**
 * The one month the calendar starts on: the running month while a bill or loan payment of it is still to pay (not paid, as core's
 * `toPay`) or a bill of it did not come, otherwise the next month the chart draws.
 */
export function startOpenMonth(calendar: Calendar, items: readonly Item[]): string | null {
  const running = calendar.months[0];
  const next = monthsWithBills(calendar).drawn[1];
  if (!running) return null;
  const unpaid = running.rows.some((r) => (r.kind === "bill" || r.kind === "loan") && r.state !== "paid") || lateItems(calendar, items).length > 0;
  return unpaid || !next ? running.month : next.month;
}
