/**
 * A payment to a person the household also gets money from.
 *
 * Decision: one person is not asked about twice. Money from a person is asked about once, as a payer. What the
 * household pays to that same person is money between people, whatever the money in was read as: Maksut yksityishenkilöille as the app's guess (source
 * "guess"), which the money the person sends back then settles (person-netting.ts). A payment that is about the same
 * sum in three months or more is left to be asked about: a steady payment to a person may be rent.
 */
import { noCard } from "./categorize-people.ts";
import { isPersonName, sameName } from "./payer-role.ts";
import { type Name, nameOf } from "./person-names.ts";
import { steadyBy } from "./returns.ts";
import type { Transaction } from "./types.ts";

/** Maksut yksityishenkilöille. */
const TO_PERSONS = "p2p";

type Row = Pick<Transaction, "id" | "counterparty" | "amountCents" | "bookingDate" | "category" | "categorySource" | "isTransfer" | "mcc" | "bankTxnCode" | "description">;

/** A person by first and last name, written in letters only: the words of the name, or null. */
function personOf(counterparty: string | null): Name | null {
  const text = counterparty?.trim() ?? "";
  const name = nameOf(text);
  return name.size >= 2 && /^[\p{L}\s-]+$/u.test(text) && isPersonName(text) ? name : null;
}

const keyOf = (name: Name): string => [...name].sort().join(" ");

/** A payment nothing recognised, to a person by name: what the guess may file. */
const isOpenPaymentToPerson = (t: Row): boolean =>
  t.amountCents < 0 && !t.isTransfer && t.category === "other" && t.categorySource === "default" && personOf(t.counterparty) !== null;

/**
 * Whether a change to one merchant's rows may move what is read of a person's money from the rest of the history. The
 * guess below reads who has sent money, and a person is a member of the household (`householdMemberTest`) by their
 * steady money in and the months the household paid them, both from the whole history. So a row counts that can
 * affect membership or be moved by it: money in read as from people, money out that is no transfer and no card payment,
 * or a row whose category or transfer state changed. `was` and `now` are the same rows before and after the change.
 * `answered`: the payer of a row has an answer, which the rest of the history does not move.
 */
export function peopleGuessReachesBeyond<R extends Row>(was: readonly R[], now: readonly R[], answered: (t: R) => boolean = () => false): boolean {
  const involvesPerson = (t: R) =>
    personOf(t.counterparty) !== null &&
    !answered(t) &&
    (t.amountCents > 0 ? t.category === "p2p_in" || (t.category === "income" && t.categorySource === "default") : t.amountCents < 0 && !t.isTransfer && noCard(t));
  return was.some((t, i) => involvesPerson(t) || involvesPerson(now[i]!) || (personOf(t.counterparty) !== null && !answered(t) && (t.category !== now[i]!.category || t.isTransfer !== now[i]!.isTransfer)));
}

/**
 * Files the open payments to a person who has sent the household money as Maksut yksityishenkilöille, a guess. Rows the
 * household or the run settled (`locked`) stay. Reads the rows of the whole history, so a run of one merchant's rows
 * leaves a row this step could reach to the full run. Changes `next` in place.
 */
export function applyPeopleGuess(next: readonly Transaction[], locked: ReadonlySet<string>): void {
  const open = next.filter((t) => isOpenPaymentToPerson(t) && !locked.has(t.id));
  if (!open.length) return;
  const senders = next.flatMap((t) => (t.amountCents > 0 ? [personOf(t.counterparty)] : [])).filter((n): n is Name => n !== null);
  if (!senders.length) return;
  const steady = steadyBy(open, (t) => keyOf(personOf(t.counterparty)!));
  for (const t of open) {
    const person = personOf(t.counterparty)!;
    if (steady.has(keyOf(person)) || !senders.some((s) => sameName(s, person))) continue;
    Object.assign(t, { category: TO_PERSONS, categorySource: "guess" });
  }
}
