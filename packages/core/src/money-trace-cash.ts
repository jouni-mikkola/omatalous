/**
 * Whose money a cash deposit on a joint account was, read from the rows of the household's other accounts. A deposit
 * names no payer (the bank writes the machine's address), so the trace would ask. Two things tell it first:
 * the card the deposit was made with, when that card pays from an account one member uses alone, and a cash withdrawal
 * of that member's within `CASH_DAYS` days before that is at least the deposit's sum.
 */
import { dayNumber } from "./dates.ts";
import type { Owner } from "./money-trace.ts";
import { normalizeIban } from "./transfers.ts";
import type { Transaction } from "./types.ts";

/** How long before a deposit a withdrawal of the same cash may have been made. */
export const CASH_DAYS = 30;

/** A booked cash deposit: money in categorised as cash that names no account. */
export const isCashDeposit = (tx: Pick<Transaction, "amountCents" | "category" | "counterpartyIban">): boolean => tx.amountCents > 0 && tx.category === "cash" && !normalizeIban(tx.counterpartyIban);

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The owner of each deposit the rows tell, by the deposit's key. `aloneOn` gives the member who uses an account alone.
 * A card whose uses on accounts of different members disagree, or two members' withdrawals that both cover a deposit,
 * tell nothing. A withdrawal covers one deposit at a time: what a deposit takes is gone from it for the later ones.
 */
export function cashOwners(deposits: readonly { key: string; tx: Transaction }[], others: readonly Transaction[], aloneOn: (accountId: string) => Owner | undefined): Map<string, Owner> {
  const cardUsers = new Map<string, Set<Owner>>();
  const withdrawals: { id: string; day: number; owner: Owner }[] = [];
  const left = new Map<string, number>();
  for (const t of others) {
    const owner = aloneOn(t.accountId);
    if (owner === undefined) continue;
    if (t.payingCard) {
      const users = cardUsers.get(t.payingCard);
      if (users) users.add(owner);
      else cardUsers.set(t.payingCard, new Set([owner]));
    }
    if (t.amountCents < 0 && t.category === "cash") {
      withdrawals.push({ id: t.id, day: dayNumber(t.bookingDate), owner });
      left.set(t.id, -t.amountCents);
    }
  }
  withdrawals.sort((a, b) => b.day - a.day || cmp(a.id, b.id));

  const out = new Map<string, Owner>();
  const byDay = [...deposits].sort((a, b) => dayNumber(a.tx.bookingDate) - dayNumber(b.tx.bookingDate) || cmp(a.key, b.key));
  for (const { key, tx } of byDay) {
    const users = tx.payingCard ? cardUsers.get(tx.payingCard) : undefined;
    if (users?.size === 1) {
      out.set(key, [...users][0]!);
      continue;
    }
    const day = dayNumber(tx.bookingDate);
    const fits = withdrawals.filter((w) => w.day <= day && day - w.day <= CASH_DAYS && left.get(w.id)! >= tx.amountCents);
    if (!fits.length || new Set(fits.map((w) => w.owner)).size !== 1) continue;
    const newest = fits[0]!;
    left.set(newest.id, left.get(newest.id)! - tx.amountCents);
    out.set(key, newest.owner);
  }
  return out;
}
