/**
 * The last step of categorisation: no row stays in Muut menot or Muut tulot.
 *
 * Decision: the household is asked about what its rows cannot say, and a row that nothing recognised still is filed
 * under the category its evidence makes most likely (source "fallback"): it counts as that category in every figure,
 * the row says it was guessed and the household changes it on the row. It is no recognition: the measure of what the app
 * knows, the register lookup and Tarkistettavat read it as they read a row at the default. Each row is read from itself
 * and from its own payee's other rows, except an intermediary's payment, which also reads a person's repayment, a row of
 * another payee: `enrichIsland` ends in the full run for a run with such a row (`readsOtherPayees`).
 *
 * Money out, the first evidence that holds:
 *   - a benefit wallet (Epassi, Smartum): a lunch-sized payment on a weekday is lunch, any other is exercise; payments of
 *     one sum follow the wallet's other payments of that sum (lunch when most of them are, exercise when most are not,
 *     and on a tie each reads its own weekday);
 *   - a payment to an intermediary of gambling money (Zimpler, Paysafe), when the merchant is the service itself and not a
 *     shop it paid for: Rahapelit only with gambling evidence from the household's own rows through that service (a row
 *     filed as gambling, or a series of round deposits with a payout that is no refund of a payment, `showsGamblingMoney`), never from the name;
 *     a payment that the refund pairing paired with money back of the same sum, or that a person repaid (once) with a text, is a purchase;
 *   - a payee that looks like a person: Maksut yksityishenkilöille;
 *   - a payee paid in a monthly run of equal sums by card or with no payee account: a subscription (rent or a premium paid
 *     between accounts is left to the bill detector);
 *   - a payment with a terminal shape or a card code, up to `CAFE_PURCHASE_CENTS`: a café or a kiosk;
 *   - any other payment: a purchase.
 * Money in: a person pays Maksut yksityishenkilöiltä; the bank's code of interest is interest; an intermediary pays
 * Rahapelit (a win) only with the same evidence, else it stays a payout (a freelance or marketplace payout comes
 * through the same services); a company's payout that names a deposit is the household's own saving coming back (Siirto säästöön);
 * any other payer stays Muut tulot (a salary or a benefit looks like a company's payout; a refund is paired by its payee
 * before this step), marked as guessed so the income report still counts it as unknown.
 */
import { daysBetween, weekdayOf } from "./dates.ts";
import { showsGamblingMoney } from "./gambling-services.ts";
import { hasTerminalShape } from "./industry.ts";
import { fold, isBenefitCard } from "./merchant.ts";
import { isUnnamedMobilePay } from "./mobilepay.ts";
import { isPersonName } from "./payer-role.ts";
import { isSavingsAccountText } from "./wording.ts";
import { partyKind } from "./party-kind.ts";
import { monthlyRunRows } from "./returns.ts";
import { CAFE_PURCHASE_CENTS, LUNCH_BENEFIT_MAX_CENTS } from "./thresholds.ts";
import type { Transaction } from "./types.ts";
import { isGamblingOperator, isGamblingTopUpService, isGamblingWord } from "./wording-gambling.ts";

/** ISO 20022 family code of interest ("MCOP-INTR"): a bank's code on money in that no word says more of. */
const INTEREST_CODE = /-INTR$/;
/** Monday to Friday, as `weekdayOf` counts from Monday 0. */
const WEEKDAY_END = 5;

/** The days after a payment within which a person's repayment of the same sum counts as its repayment. */
const REPAYMENT_DAYS = 14;

/** An intermediary of gambling money, as the merchant: a shop the service paid for names itself instead. */
const isTopUpService = (t: Transaction): boolean => isGamblingTopUpService(fold(t.merchant));

/** Whether a run holds a row whose guess reads another payee's rows: an intermediary's payment, or a person's money in with a text that no answer or role settled. */
export const readsOtherPayees = (rows: readonly Transaction[]): boolean => rows.some((t) => isTopUpService(t) || explainsPayment(t));

/** A payout that names a deposit; the bank wraps its text in lines, so a word may be cut in two. */
const namesDeposit = (t: Transaction): boolean => {
  const text = fold(t.description ?? "");
  return isSavingsAccountText(text) || isSavingsAccountText(text.replace(/\s+/g, ""));
};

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
  return new Map([...seen].filter(([, c]) => c.all >= 2 && c.lunch * 2 !== c.all).map(([key, c]) => [key, c.lunch * 2 > c.all ? "restaurants" : "fitness"]));
}

/** The intermediaries (by merchant) the household's own rows show carrying gambling: a row filed as gambling that no guess made, or the money's own pattern. */
function gamblingEvidence(next: readonly Transaction[]): Set<string> {
  const by = new Map<string, { named: boolean; paid: number[]; back: number[] }>();
  for (const t of next) {
    if (t.isTransfer || !isTopUpService(t)) continue;
    const seen = by.get(t.merchant) ?? { named: false, paid: [], back: [] };
    if (t.category === "gambling" && t.categorySource !== "fallback" && t.categorySource !== "match") seen.named = true;
    (t.amountCents > 0 ? seen.back : seen.paid).push(Math.abs(t.amountCents));
    by.set(t.merchant, seen);
  }
  return new Set([...by].filter(([, s]) => s.named || showsGamblingMoney(s.paid, s.back)).map(([merchant]) => merchant));
}

/** Money in from a person with a text that gives no gambling word: it says what the money was for (a wallet's text with no name aside). */
const isRepayer = (r: Transaction): boolean => {
  const text = fold(r.description ?? "");
  return r.amountCents > 0 && !r.isTransfer && !isUnnamedMobilePay(r) && /\p{L}{3}/u.test(text) && !isGamblingOperator(text) && !isGamblingWord(text) && !!r.counterparty?.trim() && isPersonName(r.counterparty);
};

/** A repayer no answer or role settled: the only kind of row that explains a payment outside the island. */
const explainsPayment = (r: Transaction): boolean => isRepayer(r) && r.categorySource !== "user" && r.categorySource !== "payer";

/**
 * The payments to an intermediary that something else explains: the refund pairing paired them with money back of the
 * same sum (a larger or smaller sum is a win or a cash-out), or a person
 * (money in read as from people or not read at all, no row the pairing or another step settled; wallet text with no name
 * aside) repaid the same sum with a text of what it was for (a shop's goods bought for them). One repayment explains one payment.
 * Expects `next` in date order: the pairing of repayments is greedy.
 */
function explainedPayments(next: readonly Transaction[], skip: ReadonlySet<string>, returns: ReadonlyMap<string, string>): Set<string> {
  const byId = new Map(next.map((t) => [t.id, t]));
  const refunded = new Set([...returns].filter(([back, paid]) => byId.get(back)?.amountCents === Math.abs(byId.get(paid)?.amountCents ?? Number.NaN)).map(([, paid]) => paid));
  const explained = new Set<string>(refunded);
  const used = new Set<string>();
  for (const t of next.filter((t) => t.amountCents < 0 && !t.isTransfer && isTopUpService(t) && !refunded.has(t.id))) {
    const date = t.purchaseDate ?? t.bookingDate;
    const repayment = next.find((r) => {
      const days = daysBetween(date, r.bookingDate);
      return r.amountCents === Math.abs(t.amountCents) && !r.isTransfer && !used.has(r.id) && !skip.has(r.id) && days >= 0 && days <= REPAYMENT_DAYS && (isOpen(r) || r.category === "p2p_in") && explainsPayment(r);
    });
    if (!repayment) continue;
    used.add(repayment.id);
    explained.add(t.id);
  }
  return explained;
}

function outCategory(t: Transaction, run: ReadonlySet<string>, wallet: ReadonlyMap<string, string>, gambling: ReadonlySet<string>, explained: ReadonlySet<string>): string {
  const cents = -t.amountCents;
  if (isBenefitCard(t.merchant)) return cents > LUNCH_BENEFIT_MAX_CENTS ? "fitness" : (wallet.get(sumOf(t)) ?? (isLunchSized(t) ? "restaurants" : "fitness"));
  if (isTopUpService(t) && gambling.has(t.merchant) && !explained.has(t.id)) return "gambling";
  if (isPerson(t)) return "p2p";
  if (run.has(t.id) && (isCardPayment(t) || !t.counterpartyIban?.trim())) return "subscriptions";
  return isCardPayment(t) && cents <= CAFE_PURCHASE_CENTS ? "restaurants" : "shopping";
}

function inCategory(t: Transaction, gambling: ReadonlySet<string>): string {
  if (isPerson(t)) return "p2p_in";
  if (INTEREST_CODE.test(t.bankTxnCode ?? "")) return "investment_income";
  if (isTopUpService(t) && gambling.has(t.merchant)) return "gambling";
  return t.counterparty?.trim() && namesDeposit(t) ? "savings" : "income";
}

/**
 * Files the rows still at the default. `skip`: rows another step settled or ties to a row (the household's own rules,
 * a refund and a pass-through); a purchase a refund of its sum was matched to (`returns`: money in to purchase) is filed, and the refund takes its
 * category after. Returns whether a row changed. Changes `next` in place.
 */
export function applyFallbackGuess(next: readonly Transaction[], skip: ReadonlySet<string>, returns: ReadonlyMap<string, string>): boolean {
  const open = next.filter((t) => isOpen(t) && !skip.has(t.id));
  if (!open.length) return false;
  const run = monthlyRunRows(open.filter((t) => t.amountCents < 0));
  const wallet = walletSums(open);
  const gambling = gamblingEvidence(next);
  const explained = explainedPayments(next, skip, returns);
  for (const t of open) Object.assign(t, { category: t.amountCents < 0 ? outCategory(t, run, wallet, gambling, explained) : inCategory(t, gambling), categorySource: "fallback" });
  return true;
}
