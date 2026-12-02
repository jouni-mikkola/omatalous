/**
 * Which series a saved loan's key, or an "Ei ole velan maksu" mark's key, names (`out:<account>:<payee>#<cents>`,
 * `seriesId`, ADR 0009): the same payee in any spelling of a card issuer's name, the same account and a payment the
 * series has charged. loan-detect.ts and the pages that match a loan to its series read it.
 */
import { covers, seriesMarkSubject } from "./analysis/subscription-alerts.ts";
import { NOT_LOAN_SUBJECT } from "./loan-mark.ts";
import { cardIssuerName, fold } from "./merchant.ts";
import type { RecurringSeries } from "./recurring.ts";
import { parseSeriesId, seriesId } from "./series-id.ts";
import type { Transaction } from "./types.ts";

/**
 * The series key an "Ei ole velan maksu" mark's subject names (`loan-proposal:<key>`), or null for any other subject and for a
 * key no series has. The marks route asks it before it stores such a subject.
 */
export function notLoanKey(subject: string): string | null {
  const key = subject.startsWith(NOT_LOAN_SUBJECT) ? subject.slice(NOT_LOAN_SUBJECT.length) : "";
  return parseSeriesId(key)?.accountId ? key : null;
}

/** The same payee: the same name, or two spellings of one card issuer ("Morrow Bank Asa", "Morrow Bank"), which the upgrade merged into one. */
const sameName = (a: string, b: string): boolean => a === b || (cardIssuerName(fold(a)) !== null && cardIssuerName(fold(a)) === cardIssuerName(fold(b)));

/**
 * A key with no amount names every series of its payee. Where another saved loan's key holds the same name in another
 * spelling, each of the two keeps to its own spelling: the one name is not theirs both.
 */
const spelledAlone = (key: string, others: readonly string[]): boolean =>
  parseSeriesId(key)?.product === null && others.some((other) => other !== key && sameSeriesKey(other, key));

/**
 * Whether two series keys are one series, whatever spelling of an issuer's name each was written with. `others` are
 * the other saved loans' keys: with one of them in the same name, a key with no amount matches its own spelling only.
 */
export function sameSeriesKey(a: string, b: string, others: readonly string[] = []): boolean {
  const [x, y] = [parseSeriesId(a), parseSeriesId(b)];
  if (a === b) return true;
  if (x === null || y === null || x.direction !== y.direction || x.accountId !== y.accountId || x.product !== y.product) return false;
  return spelledAlone(a, others) ? x.merchant === y.merchant : sameName(x.merchant, y.merchant);
}

/**
 * Whether a stored key (a loan's `seriesKey`, or the key of an "Ei ole velan maksu" mark) names this series: the same payee,
 * account and direction, and a payment the series has charged. `covers` owns how far apart two payments of one
 * contract can be, and reads the key as a mark on the series. Every charge is asked, so a key holds after the rate has
 * moved the payment many times. A key without a payment names every series the payee has on the account.
 */
export function names(key: string, s: Pick<RecurringSeries, "id" | "merchant">, amounts: readonly number[], others: readonly string[] = []): boolean {
  const named = parseSeriesId(key);
  const own = parseSeriesId(s.id);
  if (!named || !own || named.direction !== own.direction || named.accountId !== own.accountId || !(spelledAlone(key, others) ? named.merchant === own.merchant : sameName(named.merchant, own.merchant))) return false;
  // a key written under an old spelling of an issuer's name holds for the series under the one name; the key itself is not changed
  const subject = seriesMarkSubject({ id: seriesId({ ...named, merchant: own.merchant }), kind: "bill", typicalAmountCents: 0 });
  if (typeof named.product !== "number") return named.product === null;
  return amounts.some((cents) => covers(subject, { id: s.id, merchant: s.merchant, kind: "subscription", typicalAmountCents: cents, priceChange: null }));
}

/**
 * Whether a bank row pays the series a saved loan's key names: asked as `names` asks it of a series, with the row's own
 * payee, account and payment. `others` are the keys of the household's saved loans.
 */
export function paysSeries(key: string, t: Pick<Transaction, "accountId" | "merchant" | "amountCents">, others: readonly string[]): boolean {
  return names(key, { id: seriesId({ direction: "out", accountId: t.accountId, merchant: t.merchant, product: null }), merchant: t.merchant }, [-t.amountCents], others);
}
