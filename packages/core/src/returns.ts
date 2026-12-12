import { getCategory } from "./categories.ts";
import { closedContract, runsContract } from "./contract.ts";
import { dayNumber, monthOf } from "./dates.ts";
import { fold, UNKNOWN_MERCHANT } from "./merchant.ts";
import { isUnnamedMobilePay, matchMobilePayShares, SHARE_DAYS, takesWalletShares } from "./mobilepay.ts";
import { median } from "./stats.ts";
import { normalizeIban } from "./transfers.ts";
import type { IsoDate, Transaction } from "./types.ts";
import { isRefundText } from "./wording.ts";

/**
 * How long after a purchase the same merchant may pay it back. A shop's return period is a month or two,
 * but a card dispute (chargeback) runs 120 days and a cancelled trip or a complaint can take as long. A
 * longer window costs little: it also needs the same merchant, the same account and a purchase at least
 * as large.
 */
export const REFUND_WINDOW_DAYS = 120;
/** How long after sending money a person may pay it back. Shorter: only an exact amount from the same person is evidence. */
const PAYBACK_WINDOW_DAYS = 90;
/** How long after a purchase friends may send their shares. */
export const SHARE_WINDOW_DAYS = 10;
/** The most people one bill is split between. */
const MAX_SHARES = 8;

type ReturnInput = Pick<Transaction, "id" | "accountId" | "bookingDate" | "amountCents" | "merchant" | "counterpartyIban" | "category" | "categorySource"> &
  Partial<Pick<Transaction, "counterparty" | "description" | "status">>;

/** Refund words in a payment text. An insurance claim (KORVAUS) is income, not a refund. */
const CLAIM_TEXT = /(?<![A-Z0-9])[A-Z]*KORVAUS[A-Z]*(?![A-Z0-9])/;

/** Purchases that a payment back may cancel: spending on goods, services and people. Card bills and cash are not purchases. */
const NOT_A_PURCHASE = new Set(["card_bill", "cash"]);

/**
 * Money that comes back is not income. Finds incoming rows that cancel an
 * earlier payment and returns incoming id → the payment it cancels, so the
 * caller gives the incoming row the payment's category. Three cases:
 *
 * - a refund: the same merchant pays back, in full or in part, up to 120 days
 *   after a purchase on the same account
 * - a person pays back exactly what you sent them (a mistake, a loan repaid), up to 90 days later
 * - friends send their shares of a bill: one person sends the whole amount,
 *   or at least two different people send the same share (the bill divides by
 *   a number up to 8, cent rounding allowed) within 10 days
 *
 * A match is made only when every part fits, because a wrong match hides
 * real income and a missed one only leaves a refund in the income. Only
 * rows nothing else recognised are candidates (default income, a refund
 * word, MobilePay from a person); salary, benefits, claims and rows the user
 * categorised are never touched. A sender that pays about the same amount in
 * three or more months (rent from a lodger, an allowance) is regular income
 * and never matches. Both rows must be on the same account, which also keeps
 * transfers between own accounts out. The result depends on the rows only,
 * not on their order.
 */
export function matchReturns(txs: readonly ReturnInput[], ownIbans: ReadonlySet<string> = new Set(), locked: ReadonlySet<string> = new Set(), today?: IsoDate, householdMoney: ReadonlySet<string> = new Set()): Map<string, string> {
  const rows = sortedRows(txs);
  const regular = steadyParties(rows.filter((t) => t.amountCents > 0 && isNamed(t, ownIbans)));

  const incoming: Incoming[] = [];
  for (const t of rows) {
    if (t.amountCents <= 0 || !isNamed(t, ownIbans) || t.categorySource === "user" || locked.has(t.id)) continue;
    // MobilePay money that names no sender: a share of something the household bought, or not (decided in `pair`)
    if (isUnnamedMobilePay(t) && ((t.category === "p2p_in" && t.categorySource === "rule") || isPlainIncome(t))) {
      incoming.push({ t, day: dayNumber(t.bookingDate), person: false, share: false, wallet: true });
      continue;
    }
    if (regular.has(partyKey(t))) continue;
    if (t.category === "p2p_in" && t.categorySource === "rule") incoming.push({ t, day: dayNumber(t.bookingDate), person: true, share: true });
    else if (isPlainIncome(t)) incoming.push({ t, day: dayNumber(t.bookingDate), person: false, share: false, ...(hasRefundWord(t) ? { refund: "text" as const } : {}) });
  }
  // the first money in of each payee that no refund explains: a payee that paid the household before is no shop it only buys from
  const candidates = new Set(incoming.map((i) => i.t.id));
  const firstIncome = new Map<string, string>();
  for (const t of rows) {
    if (t.amountCents <= 0 || !isNamed(t, ownIbans) || candidates.has(t.id) || t.categorySource === "match" || getCategory(t.category).kind === "expense") continue;
    if (!firstIncome.has(partyKey(t))) firstIncome.set(partyKey(t), orderOf(t));
  }
  return pair(rows, incoming, ownIbans, today ?? latestDay(rows), firstIncome, householdMoney);
}

/**
 * The same pairing on finished rows: returning row id → the purchase it
 * cancels. The reports read it through `moneyIn`, which keeps the pairs a
 * person made and tells a shop's refund by its own rule. Every positive row in a spending category counts, a
 * refund that a rule recognised as well as one matchReturns categorised, so a
 * purchase that came back can leave the lists of largest purchases and
 * merchants. It finds the pairs matchReturns made, because a returned row
 * carries its purchase's category and the rest of the evidence is unchanged.
 */
export function pairedReturns(txs: readonly ReturnInput[], ownIbans: ReadonlySet<string> = new Set(), today?: IsoDate): Map<string, string> {
  const rows = sortedRows(txs);
  const incoming: Incoming[] = [];
  for (const t of rows) {
    if (t.amountCents > 0 && isNamed(t, ownIbans) && isUnnamedMobilePay(t) && (t.categorySource === "match" || t.category === "p2p_in" || isPlainIncome(t))) {
      incoming.push({ t, day: dayNumber(t.bookingDate), person: false, share: false, wallet: true });
      continue;
    }
    if (t.amountCents <= 0 || !isNamed(t, ownIbans) || NOT_A_PURCHASE.has(t.category) || getCategory(t.category).kind !== "expense") continue;
    // only a row that matchReturns put there can be a share of a bill: a refund a rule recognised names its shop
    incoming.push({ t, day: dayNumber(t.bookingDate), person: t.category === "p2p", share: t.categorySource === "match", ...(t.categorySource === "match" && t.category !== "p2p" ? { refund: "paired" as const } : {}) });
  }
  return incoming.length ? pair(rows, incoming, ownIbans, today ?? latestDay(rows)) : new Map();
}

/**
 * What returns read from a row's state, as a short key: two states with the same key are treated alike by
 * `matchReturns` (the rest it reads is in the bank's fields). "share" is money from a person that may be one
 * friend's part of a bill, "plain" unrecognised money in or a refund by its own word.
 */
export function returnClassOf(t: ReturnInput, ownIbans: ReadonlySet<string> = new Set(), locked = false): "purchase" | "person" | "share" | "plain" | "none" {
  if (t.amountCents < 0) {
    if (!isNamed(t, ownIbans) || NOT_A_PURCHASE.has(t.category) || getCategory(t.category).kind !== "expense") return "none";
    return t.category === "p2p" ? "person" : "purchase";
  }
  if (t.amountCents === 0 || !isNamed(t, ownIbans) || t.categorySource === "user" || locked) return "none";
  if (t.category === "p2p_in" && t.categorySource === "rule") return "share";
  return isPlainIncome(t) ? "plain" : "none";
}

interface Incoming {
  t: ReturnInput;
  day: number;
  /** MobilePay from a person: cancels only a payment to a person. */
  person: boolean;
  /** May be one friend's share of a bill paid to a business. */
  share: boolean;
  /** MobilePay money that names no sender: matched by `matchMobilePayShares` only. */
  wallet?: true;
  /** A refund by its word ("text"), or one the categorisation matched before ("paired"): it lowers its merchant's latest earlier purchase of the window when no one purchase holds it and the payee's payments together do. */
  refund?: "text" | "paired";
}

interface Purchase {
  t: ReturnInput;
  day: number;
  /** Cents of the purchase not yet cancelled. */
  left: number;
}

const sortedRows = (txs: readonly ReturnInput[]) => [...txs].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate) || a.id.localeCompare(b.id));
/** The key of a payer or payee: the account and the merchant. */
export const partyKey = (t: Pick<Transaction, "accountId" | "merchant">) => `${t.accountId}|${t.merchant}`;
/** A named payer or payee that is not one of the user's own accounts. */
export const isNamed = (t: Pick<Transaction, "merchant" | "counterpartyIban">, ownIbans: ReadonlySet<string>) => t.merchant !== UNKNOWN_MERCHANT && !ownIbans.has(normalizeIban(t.counterpartyIban) ?? "");

/** The day of the newest booked row: the history's own today where the caller knows no other. A pending row is no evidence of the day. `rows` are sorted. */
const latestDay = (rows: readonly ReturnInput[]): IsoDate => rows.findLast((t) => t.status !== "pending")?.bookingDate ?? "0000-00-00";

/** Finds the payment each incoming row cancels. `rows` are sorted by date and id. */
function pair(rows: readonly ReturnInput[], incoming: readonly Incoming[], ownIbans: ReadonlySet<string>, today: IsoDate, firstIncome?: ReadonlyMap<string, string>, householdMoney?: ReadonlySet<string>): Map<string, string> {
  if (!incoming.length) return new Map();
  const { purchases, list } = purchasesOf(rows, ownIbans);
  const contracts = contractsOf(rows, ownIbans);
  const matches = new Map<string, string>();
  pairWalletShares(list, incoming, matches);
  pairSameParty(purchases, incoming, matches);
  pairSentSums(list, incoming, matches, householdMoney);
  const overCost = pairClosedContracts(contracts, incoming, today, matches);
  pairByPayee(purchases, contracts, incoming.filter((i) => !overCost.has(i.t.id)), firstIncome, matches);
  pairBillShares(list, incoming, matches);
  return matches;
}

/** The payments a return may cancel: by party (see `partyKey`) and all of them, in the rows' order. */
function purchasesOf(rows: readonly ReturnInput[], ownIbans: ReadonlySet<string>): { purchases: Map<string, Purchase[]>; list: Purchase[] } {
  const purchases = new Map<string, Purchase[]>();
  const list: Purchase[] = [];
  for (const t of rows) {
    if (t.amountCents >= 0 || !isNamed(t, ownIbans) || NOT_A_PURCHASE.has(t.category) || getCategory(t.category).kind !== "expense") continue;
    const p = { t, day: dayNumber(t.bookingDate), left: -t.amountCents };
    list.push(p);
    const key = partyKey(t);
    const group = purchases.get(key);
    if (group) group.push(p);
    else purchases.set(key, [p]);
  }
  return { purchases, list };
}

/**
 * MobilePay shares of the household's own purchases (not bills, not people), before anything else reads the rows.
 * A row no purchase explains can still be a sum sent to a person coming back (`pairSentSums`).
 */
function pairWalletShares(list: readonly Purchase[], incoming: readonly Incoming[], matches: Map<string, string>): void {
  const wallet = incoming.filter((i) => i.wallet);
  if (!wallet.length) return;
  const byId = new Map(list.map((p) => [p.t.id, p]));
  const shares = matchMobilePayShares(
    list.filter((p) => takesWalletShares(p.t)).map((p) => ({ id: p.t.id, day: p.day, cents: -p.t.amountCents })),
    wallet.map((i) => ({ id: i.t.id, day: i.day, cents: i.t.amountCents })),
  );
  for (const [id, purchaseId] of shares) {
    matches.set(id, purchaseId);
    byId.get(purchaseId)!.left -= wallet.find((i) => i.t.id === id)!.t.amountCents;
  }
}

/** MobilePay money with no sender that no purchase explains and that equals to the cent what the household sent a person on the same account in the `SHARE_DAYS` days before is that sum coming back (a round sum too: lending 20 and getting 20 back is no chance). It runs after `pairSameParty`, so a named payback wins the payment. */
function pairSentSums(list: readonly Purchase[], incoming: readonly Incoming[], matches: Map<string, string>, householdMoney?: ReadonlySet<string>): void {
  for (const inc of incoming) {
    if (!inc.wallet || matches.has(inc.t.id)) continue;
    const sent = list.findLast((p) => p.t.category === "p2p" && !householdMoney?.has(p.t.id) && p.t.accountId === inc.t.accountId && p.left === inc.t.amountCents && p.day <= inc.day && inc.day - p.day <= SHARE_DAYS);
    if (!sent) continue;
    sent.left = 0;
    matches.set(inc.t.id, sent.t.id);
  }
}

/** Refunds from the same merchant and people paying back what they were sent. */
function pairSameParty(purchases: ReadonlyMap<string, Purchase[]>, incoming: readonly Incoming[], matches: Map<string, string>): void {
  for (const inc of incoming) {
    if (inc.wallet) continue;
    const cents = inc.t.amountCents;
    let best: Purchase | undefined;
    for (const p of purchases.get(partyKey(inc.t)) ?? []) {
      // a person is paid back the whole amount or not at all: a partial amount is not evidence
      const person = p.t.category === "p2p";
      if (p.day > inc.day || inc.day - p.day > (person ? PAYBACK_WINDOW_DAYS : REFUND_WINDOW_DAYS) || p.left < cents) continue;
      if (person && p.left !== cents) continue;
      // a MobilePay payer is matched to what was sent to a person, never to a shop's purchase
      if (inc.person && !person) continue;
      if (!best || better(p, best, cents)) best = p;
    }
    if (best) {
      best.left -= cents;
      matches.set(inc.t.id, best.t.id);
    }
  }
}

/** The payments of each party that may be a contract's: a loan's payments count as well as spending (`moneyIn` nets a loan's closing refund too). */
function contractsOf(rows: readonly ReturnInput[], ownIbans: ReadonlySet<string>): Map<string, ReturnInput[]> {
  const contracts = new Map<string, ReturnInput[]>();
  for (const t of rows) {
    if (t.amountCents >= 0 || !isNamed(t, ownIbans) || NOT_A_PURCHASE.has(t.category) || !["expense", "debt"].includes(getCategory(t.category).kind)) continue;
    const group = contracts.get(partyKey(t));
    if (group) group.push(t);
    else contracts.set(partyKey(t), [t]);
  }
  return contracts;
}

/** The refund that closes a contract takes back what the contract cost, not one payment: it is paired with the last. Together the refunds are no more than the cost: the first in date and id order is paired, one that would pass the cost is income. */
function pairClosedContracts(contracts: ReadonlyMap<string, ReturnInput[]>, incoming: readonly Incoming[], today: IsoDate, matches: Map<string, string>): Set<string> {
  const over = new Set<string>();
  const taken = new Map<string, number>();
  for (const inc of [...incoming].sort((a, b) => orderOf(a.t).localeCompare(orderOf(b.t)))) {
    const group = contracts.get(partyKey(inc.t));
    if (inc.wallet || inc.person || matches.has(inc.t.id) || !group || group.length < 3) continue;
    const closed = closedContract(group, inc.t, today);
    if (!closed) continue;
    const key = closed[closed.length - 1]!.id;
    const cost = closed.reduce((sum, t) => sum - t.amountCents, 0);
    const used = taken.get(key) ?? 0;
    if (used + inc.t.amountCents > cost) {
      over.add(inc.t.id);
      continue;
    }
    taken.set(key, used + inc.t.amountCents);
    matches.set(inc.t.id, key);
  }
  return over;
}

/**
 * A refund no single purchase holds (more than is left of any one, the window kept) is still the merchant's: it takes the
 * latest earlier purchase, when it is no more than is left of the payee's payments of the window. By its word, or, from a payee
 * the household only pays and has had no money in from before (`firstIncome`, given when the rows are not yet categorised), by
 * that alone when the payee is no contract. Else the money in is income: a refund larger than what is left stays income.
 */
function pairByPayee(purchases: ReadonlyMap<string, Purchase[]>, contracts: ReadonlyMap<string, ReturnInput[]>, incoming: readonly Incoming[], firstIncome: ReadonlyMap<string, string> | undefined, matches: Map<string, string>): void {
  const seen = new Set<string>();
  for (const inc of incoming) {
    if (inc.wallet || inc.person || matches.has(inc.t.id)) continue;
    const key = partyKey(inc.t);
    const first = firstIncome?.get(key);
    const evidence = inc.refund !== undefined || (firstIncome !== undefined && !seen.has(key) && !(first !== undefined && first < orderOf(inc.t)));
    let best: Purchase | undefined;
    let room = 0;
    const inWindow: Purchase[] = [];
    for (const p of evidence ? (purchases.get(key) ?? []) : []) {
      if (p.day > inc.day || inc.day - p.day > REFUND_WINDOW_DAYS || p.t.category === "p2p") continue;
      inWindow.push(p);
      room += p.left;
      if (!best || better(p, best, inc.t.amountCents)) best = p;
    }
    // the money in must fit what is left of the payments, with a refund word too: a payment is never cancelled by more than it cost,
    // and a bank's bonus or a deposit is no refund of a fee
    if (room < inc.t.amountCents) best = undefined;
    // a contract's own rules (closedContract) decide money from its payee: late, larger than its cost or while it runs is no refund
    if (best && inc.refund === undefined && runsContract(contracts.get(key) ?? [], inc.t)) best = undefined;
    if (best) {
      // takes off what is left of `best`, then of the others, the latest first, so the same payment is not cancelled twice
      let rest = inc.t.amountCents;
      const others = inWindow.filter((p) => p !== best).sort((a, b) => b.day - a.day || (a.t.id < b.t.id ? -1 : 1));
      for (const p of [best, ...others]) {
        const part = Math.min(rest, p.left);
        p.left -= part;
        rest -= part;
      }
      matches.set(inc.t.id, best.t.id);
    } else if (firstIncome) seen.add(key);
  }
}

/** Friends sending their shares of a bill paid to a business. */
function pairBillShares(list: readonly Purchase[], incoming: readonly Incoming[], matches: Map<string, string>): void {
  const people = incoming.filter((i) => i.share && !matches.has(i.t.id));
  if (people.length) {
    for (const p of list) {
      if (p.t.category === "p2p" || p.left <= 0) continue;
      const total = -p.t.amountCents;
      const first = lowerBound(people, p.day);
      const byAmount = new Map<number, Incoming[]>();
      for (let i = first; i < people.length && people[i]!.day <= p.day + SHARE_WINDOW_DAYS; i++) {
        const inc = people[i]!;
        if (matches.has(inc.t.id) || inc.t.accountId !== p.t.accountId) continue;
        const group = byAmount.get(inc.t.amountCents);
        if (group) group.push(inc);
        else byAmount.set(inc.t.amountCents, [inc]);
      }
      for (const [cents, group] of byAmount) {
        const senders = new Set<string>();
        const shares = group.filter((i) => !senders.has(i.t.merchant) && !!senders.add(i.t.merchant));
        const n = Math.round(total / cents);
        const fits = n === 1 ? total === cents : n >= 2 && n <= MAX_SHARES && shares.length >= 2 && Math.abs(total - n * cents) < n;
        if (!fits || p.left < cents) continue;
        for (const share of shares.slice(0, n)) {
          if (p.left < cents) break;
          p.left -= cents;
          matches.set(share.t.id, p.t.id);
        }
      }
    }
  }
}

/** The order of the rows `sortedRows` makes: the day, then the id. */
const orderOf = (t: Pick<ReturnInput, "bookingDate" | "id">) => `${t.bookingDate}|${t.id}`;

/** Whether the row's own words call it a refund (not an insurance claim). */
function hasRefundWord(t: ReturnInput): boolean {
  const text = fold([t.merchant, t.counterparty, t.description].filter(Boolean).join(" | "));
  return isRefundText(text) && !CLAIM_TEXT.test(text);
}

/** Unrecognised money in, or a refund by its own word. */
function isPlainIncome(t: ReturnInput): boolean {
  if (t.category === "income" && t.categorySource === "default") return true;
  if (t.category !== "reimbursements" || t.categorySource !== "rule") return false;
  return hasRefundWord(t);
}

/** The better of two purchases for a refund of `cents`: the same amount first, then the latest, then the lower id. */
function better(a: { t: ReturnInput; day: number; left: number }, b: { t: ReturnInput; day: number; left: number }, cents: number): boolean {
  const exactA = a.left === cents ? 1 : 0;
  const exactB = b.left === cents ? 1 : 0;
  if (exactA !== exactB) return exactA > exactB;
  if (a.day !== b.day) return a.day > b.day;
  return a.t.id < b.t.id;
}

function lowerBound(items: readonly { day: number }[], day: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid]!.day < day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A sum is "about the same" as a median within this share of it. */
export const STEADY_BAND = 0.1;

/**
 * The keys whose rows move about the same amount (within `STEADY_BAND` of their median) in three or more different
 * months, with that median. `keyOf` may leave a row out with null. The rows should be of one direction.
 */
export function steadyBy<T extends Pick<Transaction, "amountCents" | "bookingDate">>(rows: readonly T[], keyOf: (t: T) => string | null): Map<string, number> {
  const byKey = new Map<string, T[]>();
  for (const t of rows) {
    const key = keyOf(t);
    if (key === null) continue;
    const group = byKey.get(key);
    if (group) group.push(t);
    else byKey.set(key, [t]);
  }
  const out = new Map<string, number>();
  for (const [key, list] of byKey) {
    if (list.length < 3) continue;
    const typical = median(list.map((t) => t.amountCents));
    const months = new Set(list.filter((t) => Math.abs(t.amountCents - typical) <= Math.abs(typical) * STEADY_BAND).map((t) => monthOf(t.bookingDate)));
    if (months.size >= 3) out.set(key, typical);
  }
  return out;
}

/**
 * Parties (account and merchant, see `partyKey`) that move about the same amount in three or more different months,
 * the rows being all of one direction: rent from a lodger or to a landlord, a regular allowance. Money in from one is
 * income, never a refund; money out to one is a steady payee, not a single gift.
 */
export const steadyParties = (rows: readonly Pick<Transaction, "accountId" | "merchant" | "amountCents" | "bookingDate">[]): Set<string> => new Set(steadyBy(rows, partyKey).keys());

/** Sums within this share of the smallest of a group are "equal" for a lease. */
const LEASE_BAND = 0.05;
/** Days between two payments of a monthly run, and the payments that make a run. */
const RUN_GAP = [25, 35] as const;
const RUN_MIN = 3;

/**
 * The rows that belong to a monthly run of equal payments: of one party (see `partyKey`), sums within `LEASE_BAND` of
 * each other, paid at gaps of 25 to 35 days, at least three in a row. Each run is judged by itself: two cars of one
 * lessor are two runs, a rental of another sum in the same years is none. The rows should be of one direction.
 */
export function monthlyRunRows(rows: readonly Pick<Transaction, "id" | "accountId" | "merchant" | "amountCents" | "bookingDate">[]): Set<string> {
  const byParty = new Map<string, (typeof rows)[number][]>();
  for (const t of rows) byParty.set(partyKey(t), [...(byParty.get(partyKey(t)) ?? []), t]);
  const out = new Set<string>();
  const close = (run: typeof rows[number][]) => {
    if (run.length >= RUN_MIN) for (const t of run) out.add(t.id);
  };
  const walk = (group: (typeof rows)[number][]) => {
    const byDate = [...group].sort((a, b) => a.bookingDate.localeCompare(b.bookingDate) || a.id.localeCompare(b.id));
    let run: typeof byDate = [];
    for (const t of byDate) {
      const gap = run.length ? dayNumber(t.bookingDate) - dayNumber(run[run.length - 1]!.bookingDate) : 0;
      if (run.length && (gap < RUN_GAP[0] || gap > RUN_GAP[1])) {
        close(run);
        run = [];
      }
      run.push(t);
    }
    close(run);
  };
  for (const list of byParty.values()) {
    const bySum = [...list].sort((a, b) => Math.abs(a.amountCents) - Math.abs(b.amountCents));
    let group: typeof bySum = [];
    for (const t of bySum) {
      if (group.length && Math.abs(t.amountCents) > Math.abs(group[0]!.amountCents) * (1 + LEASE_BAND)) {
        walk(group);
        group = [];
      }
      group.push(t);
    }
    walk(group);
  }
  return out;
}
