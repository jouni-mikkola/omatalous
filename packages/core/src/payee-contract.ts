/**
 * One contract is one payee: a payment is told by the account it goes to and its reference number, whatever the bank
 * calls the payee that month. A purchase paid in instalments is invoiced under the shop's name at first and under the
 * finance company's later, to the same account, and other contracts of the same account keep the shop's name to their
 * end. The account's holder is the lender, so every payment with a reference to an account that a rule reads as a
 * lender's is a debt payment, not consumption.
 *
 * The step reads rows of several payee names, so a run of one merchant's rows (`enrichIsland`) leaves it to the full
 * run: `contractsReachBeyond`, and a row this step moved is not what the island's own steps give.
 */
import { referenceOf } from "./card-channel.ts";
import { getCategory } from "./categories.ts";
import { normalizeIban } from "./transfers.ts";
import type { Transaction } from "./types.ts";

/** The account of a payment with a reference number, or null: a payment without one is no invoice of a contract. */
const invoicedAccount = (t: Transaction): string | null => (t.amountCents < 0 && !t.isTransfer && referenceOf(t) !== "" ? normalizeIban(t.counterpartyIban) : null);

/** A row that tells its account is a lender's: a rule read the payee's name as a lender. */
const teaches = (t: Transaction): boolean => t.category === "loans" && t.categorySource === "rule" && invoicedAccount(t) !== null;

/** Sources that settled a row for good: the household's choice, a pairing or a match of the run. */
const SETTLED: ReadonlySet<string> = new Set(["user", "transfer", "match", "payer"]);

/** A row the lender's account may turn into a debt payment: consumption by a name or a guess, never a debt, a saving or a settled row. */
const learns = (t: Transaction): boolean => getCategory(t.category).kind === "expense" && !SETTLED.has(t.categorySource) && invoicedAccount(t) !== null;

/** The accounts some row names a lender for. */
function lenderAccounts(rows: readonly Transaction[]): Set<string> {
  return new Set(rows.filter(teaches).map((t) => invoicedAccount(t)!));
}

/**
 * Reads the invoices paid to a lender's account under another name as `loans`. Rows the household or the run settled
 * (`locked`) stay. Changes `next` in place.
 */
export function applyPayeeContracts(next: readonly Transaction[], locked: ReadonlySet<string>): void {
  const lenders = lenderAccounts(next);
  if (!lenders.size) return;
  for (const t of next) {
    if (learns(t) && !locked.has(t.id) && lenders.has(invoicedAccount(t)!)) Object.assign(t, { category: "loans", categorySource: "rule" });
  }
}

/**
 * Whether a change to the rows given reaches rows outside them, or needs them: an account began or stopped being named
 * a lender's by the rows, or a row began to be one a lender's account may turn (a lender's name on the account may
 * stand on a row outside). A row that stops being one is left as the change made it. `was` and `now` are the same rows
 * before and after the change, after this step, with the rows the household's rules settled.
 */
export function contractsReachBeyond(was: { rows: readonly Transaction[]; settled: ReadonlySet<string> }, now: { rows: readonly Transaction[]; settled: ReadonlySet<string> }): boolean {
  const [before, after] = [lenderAccounts(was.rows), lenderAccounts(now.rows)];
  if (before.size !== after.size || [...before].some((iban) => !after.has(iban))) return true;
  const open = (state: typeof was, t: Transaction) => learns(t) && !state.settled.has(t.id);
  return now.rows.some((t, i) => open(now, t) && !open(was, was.rows[i]!));
}
