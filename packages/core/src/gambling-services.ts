/**
 * A payment service that carries gambling money, read by what the household's own rows show.
 *
 * Decision: the household sees what it gambles away and wins. A deposit through Trustly or Zimpler names the casino in
 * its text and is Rahapelit; the payout comes back with a reference number only, so it reads as income or as Muut menot.
 * The same service is not always gambling (it pays shops and refunds too), so a row that names only the service follows
 * the household's own gambling through the same service: with no gambling row from it, nothing changes.
 */
import { fold } from "./merchant.ts";
import { PAYMENT_SERVICES } from "./payment-services.ts";
import type { Transaction } from "./types.ts";
import { words } from "./wording.ts";

const SERVICES = PAYMENT_SERVICES.filter((s) => s.textMerchant).map((s) => ({ name: s.name, re: words(s.names.join("|"), true) }));

/** The text-merchant service a row's payee names, else null. */
const serviceOf = (t: Transaction): string | null => {
  const payee = fold(t.counterparty ?? t.merchant);
  return SERVICES.find((s) => s.re.test(payee))?.name ?? null;
};

/**
 * Reads the rows that name only a service as `gambling` when another row of the same service is gambling. Rows the
 * household or the run settled, and rows with a category of their own, stay. Changes `next` in place.
 */
export function applyGamblingServices(next: readonly Transaction[], locked: ReadonlySet<string>): void {
  const proven = new Set<string>();
  for (const t of next) {
    const service = t.category === "gambling" && !t.isTransfer ? serviceOf(t) : null;
    if (service) proven.add(service);
  }
  if (!proven.size) return;
  for (const t of next) {
    if (t.categorySource !== "default" || t.isTransfer || locked.has(t.id) || (t.category !== "other" && t.category !== "income")) continue;
    const service = serviceOf(t);
    if (service && proven.has(service)) Object.assign(t, { category: "gambling", categorySource: "rule" });
  }
}
