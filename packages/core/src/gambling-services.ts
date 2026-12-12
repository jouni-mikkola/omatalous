/**
 * A payment service that carries gambling money, read by what the household's own rows show.
 *
 * Decision: the household sees what it gambles away and wins. A deposit through Trustly or Zimpler names the casino in
 * its text and is Rahapelit; the payout comes back with a reference number only, so it reads as income or as Muut menot.
 * The same service is not always gambling (it pays shops and refunds too), so a row that names only the service follows
 * the household's own gambling through the same service. With no gambling row from it the service is only an
 * intermediary: what it is for is not known, and money it pays in is first the household's own money coming back, so it
 * lowers the category the household's payments to the service have and is no income.
 */
import { getCategory } from "./categories.ts";
import { fold } from "./merchant.ts";
import { PAYMENT_SERVICES, serviceNamed } from "./payment-services.ts";
import type { Transaction } from "./types.ts";
import { words } from "./wording.ts";

const SERVICES = PAYMENT_SERVICES.filter((s) => s.textMerchant).map((s) => ({ name: s.name, re: words(s.names.join("|"), true) }));

const ROUND_DEPOSIT_CENTS = 500;
const ROUND_DEPOSITS = 4;

/**
 * Whether the money through one service shows gambling: a series of round deposits and a payout that is no sum paid (a
 * refund returns the sum paid). Either alone says nothing: a voucher is sold in round sums, and a part of an order is
 * refunded in a sum no payment was. `paid` and `back` are positive sums.
 */
export function showsGamblingMoney(paid: readonly number[], back: readonly number[]): boolean {
  const round = paid.filter((cents) => cents % ROUND_DEPOSIT_CENTS === 0).length;
  return round >= ROUND_DEPOSITS && back.some((cents) => !paid.includes(cents));
}

/** The text-merchant service a row's payee names, else null. */
const serviceOf = (t: Transaction): string | null => {
  const payee = fold(t.counterparty ?? t.merchant);
  return SERVICES.find((s) => s.re.test(payee))?.name ?? null;
};

/**
 * Reads the rows that name only a service as `gambling` when another row of the same service is gambling. Of a service
 * with no such row, unrecognised money in takes the category most of the household's payments to the service alone have
 * (the first by name on a tie). Rows the household or the run settled, and rows with a category of their own, stay.
 * Changes `next` in place.
 */
export function applyGamblingServices(next: readonly Transaction[], locked: ReadonlySet<string>): void {
  const proven = new Set<string>();
  for (const t of next) {
    const service = t.category === "gambling" && !t.isTransfer ? serviceOf(t) : null;
    if (service) proven.add(service);
  }
  // a service that names no casino in any row still shows the pattern of one
  const money = new Map<string, { paid: number[]; back: number[] }>();
  for (const t of next) {
    const service = t.isTransfer ? null : serviceOf(t);
    if (!service) continue;
    const seen = money.get(service) ?? { paid: [], back: [] };
    (t.amountCents < 0 ? seen.paid : seen.back).push(Math.abs(t.amountCents));
    money.set(service, seen);
  }
  for (const [service, seen] of money) if (showsGamblingMoney(seen.paid, seen.back)) proven.add(service);
  for (const t of next) {
    if (t.categorySource !== "default" || t.isTransfer || locked.has(t.id) || (t.category !== "other" && t.category !== "income")) continue;
    const service = serviceOf(t);
    if (service && proven.has(service)) Object.assign(t, { category: "gambling", categorySource: "rule" });
  }
  // the spending categories of the payments that name a service alone, by service
  const paid = new Map<string, Map<string, number>>();
  for (const t of next) {
    const service = t.amountCents < 0 && !t.isTransfer && getCategory(t.category).kind === "expense" ? serviceNamed(t.merchant) : null;
    if (!service || serviceOf(t) !== service) continue;
    const votes = paid.get(service) ?? new Map<string, number>();
    paid.set(service, votes.set(t.category, (votes.get(t.category) ?? 0) + 1));
  }
  for (const t of next) {
    if (t.amountCents <= 0 || t.categorySource !== "default" || t.category !== "income" || t.isTransfer || locked.has(t.id)) continue;
    const votes = paid.get(serviceNamed(t.merchant) ?? "");
    if (!votes || serviceOf(t) !== serviceNamed(t.merchant)) continue;
    const [category] = [...votes].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]!;
    Object.assign(t, { category, categorySource: "rule" });
  }
}
