/**
 * The last step of categorisation: no row stays in Muut menot or Muut tulot.
 *
 * Decision: the household is asked about what its rows cannot say, and a row that nothing recognised still is filed
 * under the category its evidence makes most likely (source "fallback"): it counts as that category in every figure,
 * the row says it was guessed and the household changes it on the row. It is no recognition: the measure of what the app
 * knows, the register lookup and Tarkistettavat read it as they read a row at the default. Each row is read from itself
 * and from its own payee's other rows alone, so a run of one merchant's rows (`enrichIsland`) agrees with the full run.
 *
 * Money out, the first evidence that holds:
 *   - a benefit wallet (Epassi, Smartum): a lunch-sized payment on a weekday is lunch, any other is exercise; payments of
 *     one sum follow the wallet's other payments of that sum (lunch when most of them are);
 *   - a payment service whose payments are mostly top-ups of a gambling account (Zimpler, Paysafe): Rahapelit;
 *   - a payee that looks like a person: Maksut yksityishenkilöille;
 *   - a payee paid in a monthly run of equal sums by card or with no payee account: a subscription (rent or a premium paid
 *     between accounts is left to the bill detector);
 *   - a payment with a terminal shape or a card code, up to `CAFE_PURCHASE_CENTS`: a café or a kiosk;
 *   - any other payment: a purchase.
 * Money in: a person pays Maksut yksityishenkilöiltä; the bank's code of interest is interest; a top-up service pays
 * Rahapelit (a win); a company's payout that names a deposit is the household's own saving coming back (Siirto säästöön);
 * any other payer stays Muut tulot (a salary or a benefit looks like a company's payout; a refund is paired by its payee
 * before this step), marked as guessed so the income report still counts it as unknown.
 */
import { weekdayOf } from "./dates.ts";
import { hasTerminalShape } from "./industry.ts";
import { fold, isBenefitCard } from "./merchant.ts";
import { partyKind } from "./party-kind.ts";
import { monthlyRunRows } from "./returns.ts";
import { CAFE_PURCHASE_CENTS, LUNCH_BENEFIT_MAX_CENTS } from "./thresholds.ts";
import type { Transaction } from "./types.ts";
import { isGamblingTopUpService } from "./wording-gambling.ts";

/** ISO 20022 family code of interest ("MCOP-INTR"): a bank's code on money in that no word says more of. */
const INTEREST_CODE = /-INTR$/;
/** Monday to Friday, as `weekdayOf` counts from Monday 0. */
const WEEKDAY_END = 5;

/** A payment service of top-ups of a gambling account. */
const isTopUpService = (t: Transaction): boolean => isGamblingTopUpService(fold(t.counterparty ?? t.merchant));

/** A payout that names a deposit; the bank wraps its text in lines, so a word may be cut in two. */
const namesDeposit = (t: Transaction): boolean => /TALLETUS/.test(fold(t.description ?? "").replace(/\s+/g, ""));

/** A row at the default: Muut menot for money out, Muut tulot for money in. */
const isOpen = (t: Transaction): boolean =>
  t.categorySource === "default" && !t.isTransfer && ((t.amountCents < 0 && t.category === "other") || (t.amountCents > 0 && t.category === "income"));

/** A payment a card terminal left: its description has the shape of a sale, or the bank gave a card code. */
const isCardPayment = (t: Transaction): boolean => hasTerminalShape(t) || !!t.mcc;

/** A card payment names the shop and its town, which is shaped like a person's name; only a payment to an account is to a person. */
const isPerson = (t: Transaction): boolean => !!t.counterparty?.trim() && !!t.counterpartyIban?.trim() && !isCardPayment(t) && partyKind(t.counterparty, t.description ?? "") === "person";

const isLunchSized = (t: Transaction): boolean => weekdayOf(t.purchaseDate ?? t.bookingDate) < WEEKDAY_END && -t.amountCents <= LUNCH_BENEFIT_MAX_CENTS;
const sumOf = (t: Transaction): string => `${t.merchant}\u0000${t.amountCents}`;

/** The wallet's payments of one sum, when there are two or more: lunch when most of them are lunch-sized on a weekday. */
function walletSums(open: readonly Transaction[]): Map<string, string> {
  const seen = new Map<string, { lunch: number; all: number }>();
  for (const t of open.filter((o) => o.amountCents < 0 && isBenefitCard(o.merchant))) {
    const count = seen.get(sumOf(t)) ?? { lunch: 0, all: 0 };
    seen.set(sumOf(t), { lunch: count.lunch + (isLunchSized(t) ? 1 : 0), all: count.all + 1 });
  }
  return new Map([...seen].filter(([, c]) => c.all >= 2).map(([key, c]) => [key, c.lunch * 2 > c.all ? "restaurants" : "fitness"]));
}

function outCategory(t: Transaction, run: ReadonlySet<string>, wallet: ReadonlyMap<string, string>): string {
  const cents = -t.amountCents;
  if (isBenefitCard(t.merchant)) return cents > LUNCH_BENEFIT_MAX_CENTS ? "fitness" : (wallet.get(sumOf(t)) ?? (isLunchSized(t) ? "restaurants" : "fitness"));
  if (isTopUpService(t)) return "gambling";
  if (isPerson(t)) return "p2p";
  if (run.has(t.id) && (isCardPayment(t) || !t.counterpartyIban?.trim())) return "subscriptions";
  return isCardPayment(t) && cents <= CAFE_PURCHASE_CENTS ? "restaurants" : "shopping";
}

function inCategory(t: Transaction): string {
  if (isPerson(t)) return "p2p_in";
  if (INTEREST_CODE.test(t.bankTxnCode ?? "")) return "investment_income";
  if (isTopUpService(t)) return "gambling";
  return t.counterparty?.trim() && namesDeposit(t) ? "savings" : "income";
}

/**
 * Files the rows still at the default. `skip`: rows another step settled or ties to a row (the household's own rules,
 * a refund and a pass-through); a purchase a refund was matched to is filed, and the refund takes its category after.
 * Returns whether a row changed. Changes `next` in place.
 */
export function applyFallbackGuess(next: readonly Transaction[], skip: ReadonlySet<string>): boolean {
  const open = next.filter((t) => isOpen(t) && !skip.has(t.id));
  if (!open.length) return false;
  const run = monthlyRunRows(open.filter((t) => t.amountCents < 0));
  const wallet = walletSums(open);
  for (const t of open) Object.assign(t, { category: t.amountCents < 0 ? outCategory(t, run, wallet) : inCategory(t), categorySource: "fallback" });
  return true;
}
