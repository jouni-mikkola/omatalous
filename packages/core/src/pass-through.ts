/**
 * Money that only passes through the household: someone outside it sends a sum and the same sum goes out to another
 * party, or the household pays and someone else pays it back to the cent. Neither row is the household's income or
 * spending, so both take the category `pass_through` (a neutral one, like an own transfer).
 *
 * Returns (returns.ts) pair money that comes back from the party it was paid to, on the same account. This pairs two
 * different parties on any of the accounts, and equal sums meet by chance, so each case asks for more:
 *
 * - a run: the same sender's sums meet payments of one contract (the payee's account and reference, else the payee's
 *   name) to the cent within `NEAR_DAYS` days in `RUN_MONTHS` months or more. A bill someone else pays through the
 *   household: every such pair of the two is passed on, whatever the sum.
 * - one pair: a sum of `MIN_CENTS` at least that only one row in and one row out have within the days (every row that
 *   is no own transfer counts, whatever its category), neither of them a sum its party pays in three months or more
 *   (a rent, an instalment). From a person a sum in whole fives of euros
 *   must be of the same day, any other within `NEAR_DAYS` days. From a business (a marketplace paying a sale out) it
 *   must be of the same day, no whole euros, and go on to a person.
 *
 * A member of the household is no outside party: money from or to a holder of the accounts is never passed on. Rows
 * the household categorised, transfers and rows a return or a rule of the household settled take no part.
 */
import { payeeKey } from "./card-channel.ts";
import { getCategory } from "./categories.ts";
import { type Holders } from "./categorize-people.ts";
import { dayNumber, monthOf } from "./dates.ts";
import { fold } from "./merchant.ts";
import { isUnnamedMobilePay } from "./mobilepay.ts";
import { nameOf, samePerson } from "./person-names.ts";
import { isNamed } from "./returns.ts";
import type { Transaction } from "./types.ts";
import { isPersonShaped } from "./wording.ts";

export const PASS_THROUGH = "pass_through";

/** A bank books a weekend's payment on Monday: Friday to Monday is this many days. */
const NEAR_DAYS = 3;
const RUN_MONTHS = 3;
/** One pair below this is as likely two rows of the same price. */
const MIN_CENTS = 5000;
/** A sum in whole fives of euros is one people send for anything. */
const ROUND_CENTS = 500;

/** Money in that may be passed on: income nothing better names, from a person or a business. Pay, benefits and refunds by their rules are not. */
const IN_CATEGORIES: ReadonlySet<string> = new Set(["income", "p2p_in", "sales"]);
/** Payments that pass nothing on: cash, a card's hold and the bank's own fees. */
const NOT_PASSED: ReadonlySet<string> = new Set(["cash", "hold", "fees"]);

interface Side {
  t: Transaction;
  day: number;
  cents: number;
  party: string;
  person: boolean;
}

/** Whether a row may be one side of a pair, by its own state: what `passThroughReachesBeyond` compares. */
function sideOf(t: Transaction, ownIbans: ReadonlySet<string>): "in" | "out" | null {
  if (t.amountCents === 0 || t.isTransfer || t.categorySource === "user" || t.categorySource === "transfer" || t.status === "pending" || !isNamed(t, ownIbans) || isUnnamedMobilePay(t)) return null;
  if (t.amountCents > 0) return IN_CATEGORIES.has(t.category) ? "in" : null;
  const kind = getCategory(t.category).kind;
  return (kind === "expense" || kind === "debt") && !NOT_PASSED.has(t.category) ? "out" : null;
}

/**
 * Money in → the payment it is passed on as (or paid back for). `exclude`: rows settled already (a return's two rows,
 * the household's rules). The result depends on the rows only, not on their order.
 */
export function matchPassThrough(txs: readonly Transaction[], ownIbans: ReadonlySet<string>, holders: Holders, exclude: ReadonlySet<string> = new Set()): Map<string, string> {
  const household = [holders.user, ...holders.others].filter((name): name is NonNullable<typeof name> => !!name);
  const inHousehold = new Map<string, boolean>();
  const isMember = (t: Transaction) => {
    const name = t.counterparty ?? t.merchant;
    let member = inHousehold.get(name);
    if (member === undefined) inHousehold.set(name, (member = household.length > 0 && household.some((h) => samePerson(nameOf(name), h))));
    return member;
  };
  const ins: Side[] = [];
  const outs = new Map<number, Side[]>();
  // every row that moved a sum, by the signed sum: two rows of one sum in the days leave it open which one was passed on
  const moved = new Map<number, number[]>();
  // months in which a party moved the same sum in the same direction: three is a rent, a wage or an instalment
  const months = new Map<string, Set<string>>();
  const steadyKey = (t: Transaction) => `${t.amountCents}\u0000${fold(t.merchant)}`;
  for (const t of txs) {
    if (t.isTransfer || t.amountCents === 0) continue;
    const key = steadyKey(t);
    const set = months.get(key);
    if (set) set.add(monthOf(t.bookingDate));
    else months.set(key, new Set([monthOf(t.bookingDate)]));
    moved.set(t.amountCents, [...(moved.get(t.amountCents) ?? []), dayNumber(t.bookingDate)]);
    const side = exclude.has(t.id) ? null : sideOf(t, ownIbans);
    if (!side || isMember(t)) continue;
    const party = fold(t.merchant);
    const s: Side = { t, day: dayNumber(t.bookingDate), cents: Math.abs(t.amountCents), party, person: isPersonShaped(party) };
    if (side === "in") ins.push(s);
    else outs.set(s.cents, [...(outs.get(s.cents) ?? []), s]);
  }
  const order = (a: Side, b: Side) => a.day - b.day || (a.t.id < b.t.id ? -1 : 1);
  ins.sort(order);
  for (const list of outs.values()) list.sort(order);
  const steady = (s: Side) => months.get(steadyKey(s.t))!.size >= RUN_MONTHS;
  const near = (i: Side) => (outs.get(i.cents) ?? []).filter((o) => Math.abs(o.day - i.day) <= NEAR_DAYS && o.party !== i.party);
  const contractOf = (o: Side) => payeeKey(o.t) ?? o.party;

  // runs: a sender and a contract that meet in three months or more
  const met = new Map<string, Set<string>>();
  const runKey = (i: Side, o: Side) => `${i.party}\u0000${contractOf(o)}`;
  for (const i of ins) {
    for (const o of near(i)) {
      const key = runKey(i, o);
      met.set(key, (met.get(key) ?? new Set()).add(monthOf(i.t.bookingDate)));
    }
  }
  const pairs = new Map<string, string>();
  const used = new Set<string>();
  const nearest = (i: Side, list: readonly Side[]) => list.reduce<Side | null>((best, o) => (!best || Math.abs(o.day - i.day) < Math.abs(best.day - i.day) ? o : best), null);
  for (const i of ins) {
    const o = nearest(i, near(i).filter((o) => !used.has(o.t.id) && met.get(runKey(i, o))!.size >= RUN_MONTHS));
    if (!o) continue;
    pairs.set(i.t.id, o.t.id);
    used.add(o.t.id);
  }

  // one pair: the only row in and the only row out of the sum in their days
  const open = ins.filter((i) => !pairs.has(i.t.id));
  const single: [Side, Side][] = [];
  for (const i of open) {
    if (i.cents < MIN_CENTS || steady(i)) continue;
    const candidates = near(i).filter((o) => !used.has(o.t.id));
    const o = candidates[0];
    if (candidates.length !== 1 || !o || steady(o)) continue;
    const alone = (cents: number, day: number) => moved.get(cents)!.filter((d) => Math.abs(d - day) <= NEAR_DAYS).length === 1;
    if (!alone(-i.cents, i.day) || !alone(i.cents, o.day)) continue;
    const sameDay = i.day === o.day;
    const fits = i.person ? sameDay || i.cents % ROUND_CENTS !== 0 : sameDay && i.cents % 100 !== 0 && o.t.category === "p2p";
    if (fits) single.push([i, o]);
  }
  for (const [i, o] of single) pairs.set(i.t.id, o.t.id);
  return pairs;
}

/** Gives both rows of every pair the neutral category. Changes `next` in place. */
export function applyPassThrough(next: readonly Transaction[], pairs: ReadonlyMap<string, string>): void {
  if (!pairs.size) return;
  const ids = new Set([...pairs.keys(), ...pairs.values()]);
  for (const t of next) if (ids.has(t.id)) Object.assign(t, { category: PASS_THROUGH, categorySource: "rule", isTransfer: false });
}

/** A row outside the rows of a change, as far as the pairing reads it: its signed sum and its day. */
export type MovedSum = Pick<Transaction, "amountCents" | "bookingDate">;

/**
 * Whether a change to some rows may change the pairs, which are made over the whole history: a row began or stopped
 * being one that may be a side of a pair, and the opposite sum moved within the days, among the rows or outside them
 * (`outside`). A row with no such sum near it pairs with nothing either way, and what keeps a pair from being the only
 * one is every row's sum and day, which no change of a category moves. `was` and `now` are the same rows before and
 * after the change, as the pairing reads them, with the rows the household's rules settled. A row that is paired is
 * stored with the neutral category, which no step of a run of one merchant gives, so such a run ends in the full run
 * by itself.
 */
export function passThroughReachesBeyond(
  was: { rows: readonly Transaction[]; settled: ReadonlySet<string> },
  now: { rows: readonly Transaction[]; settled: ReadonlySet<string> },
  ownIbans: ReadonlySet<string>,
  outside: readonly MovedSum[],
): boolean {
  const side = (state: typeof was, t: Transaction) => (state.settled.has(t.id) ? null : sideOf(t, ownIbans));
  const changed = was.rows.filter((t, i) => side(was, t) !== side(now, now.rows[i]!));
  if (!changed.length) return false;
  const others = [...outside, ...was.rows];
  return changed.some((t) => others.some((o) => o !== t && o.amountCents === -t.amountCents && Math.abs(dayNumber(o.bookingDate) - dayNumber(t.bookingDate)) <= NEAR_DAYS));
}
