/**
 * Payer roles: what money from a steady payer is (`household`: a member of the household, whose money moves both ways and is
 * money between members, so it acts on money out too). One answer per payer (per member, with a household default) moves
 * every row of that payer, past and future. The run stores the result as the row's category (source `payer`), so every
 * sum reads one answer; `applyPayerRoles` is the one place a role acts, and `categoryUnderRole` the one table of what
 * a role does to a category.
 *
 * A payer is the row's IBAN when it has one, else the folded words of its counterparty. A row with neither has no payer.
 */
import { getCategory } from "./categories.ts";
import { dayNumber, monthOf } from "./dates.ts";
import { fold } from "./merchant.ts";
import { isPaymentFor, isSharedPurchase, isUnnamedMobilePay, nearestPurchase } from "./mobilepay.ts";
import { nameOf, type Name, samePerson } from "./person-names.ts";
import { steadyBy, STEADY_BAND } from "./returns.ts";
import { normalizeIban } from "./transfers.ts";
import type { PayerInput, PayerRole, PayerRoleRow, Transaction } from "./types.ts";
import { HOUSEHOLD_MEMBER_MONTHS } from "./thresholds.ts";
import { hasPayeeForm, isMaintenanceText, isPaymentMethodName, isRent } from "./wording.ts";

/** The roles in the order a page offers them. */
export const PAYER_ROLES = ["cost_share", "sales", "own_money", "household", "gift", "pay"] as const satisfies readonly PayerRole[];

/**
 * The roles a payer may be asked about. Own money is for a payer that is a person (money from people), a household member
 * for any payer with a person's name: both are never a company's.
 */
export const rolesOfPayer = (isPerson: boolean, hasPersonName: boolean = isPerson): readonly PayerRole[] =>
  PAYER_ROLES.filter((r) => (r !== "own_money" || isPerson) && (r !== "household" || hasPersonName));

/** A household default can be any role but `own_money`: whose own money it is only a member can say. */
const DEFAULT_ROLES: readonly PayerRole[] = PAYER_ROLES.filter((r) => r !== "own_money");

type PayerRow = Pick<Transaction, "counterparty" | "counterpartyIban"> & Partial<Pick<Transaction, "description">>;

/** The name MobilePay money gets when the bank names no sender: all such rows are one payer. */
const WALLET_PAYER = "MobilePay";
/** That payer's key. */
export const WALLET_PAYER_KEY = "name:MOBILEPAY";

/** The name a row's payer is known by: the counterparty, else for MobilePay money that names no one, the wallet's. */
const payerNameOf = (t: PayerRow): string => (t.counterparty?.trim() ? t.counterparty : isUnnamedMobilePay(t) ? WALLET_PAYER : "");

/** How many unrelated names make an account a pool: two may be a couple or a joint account, three are different payers. */
const POOLED_NAMES = 3;
const NO_ACCOUNTS: ReadonlySet<string> = new Set();

/**
 * One person written two ways when the names are counted for a pool: the same person (`sameName`), or a name that is the
 * other with initials for some first names ("M Meikalainen" for "Matti Meikalainen"). A joint account's holders and their
 * variants are then one group, since they share a word.
 */
function relatedNames(a: Name, b: Name): boolean {
  const abbreviates = (short: Name, long: Name) =>
    [...short].some((w) => w.length > 1 && long.has(w)) && [...short].every((w) => long.has(w) || (w.length === 1 && [...long].some((l) => l.startsWith(w))));
  return sameName(a, b) || abbreviates(a, b) || abbreviates(b, a);
}

/** How many unrelated people the names are: the groups of names that chain by `relatedNames`, whatever the order of the names. */
function unrelatedCount(names: readonly Name[]): number {
  const parent = names.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  // only names that share a word can be related
  const byWord = new Map<string, number[]>();
  names.forEach((name, i) => {
    for (const word of name) byWord.set(word, [...(byWord.get(word) ?? []), i]);
  });
  names.forEach((name, i) => {
    for (const word of name) for (const j of byWord.get(word)!) if (j > i && find(i) !== find(j) && relatedNames(name, names[j]!)) parent[find(j)] = find(i);
  });
  return new Set(names.map((_, i) => find(i))).size;
}

/**
 * The accounts that many unrelated senders pay from, as a wallet operator's or a payment processor's account does: the
 * account number tells no person from another there, so a payer is known by its name. The names are those of the money
 * in on the account, the senders: money out names payees the household chose, which says nothing of who pays from the
 * account, and the rows a merchant's run is handed (`payerRows`) are money in only, so every place reads the same set.
 * Only a person's name counts, two words at least: a company's or a payment channel's names, a one-word name and the
 * variants of one name never make a pool. Wallet money that names no sender is never keyed by its account (`ibanOf`),
 * so it is no name to count. The count does not depend on the order of the rows.
 */
export function pooledIbans(rows: readonly (PayerRow & Pick<Transaction, "amountCents">)[]): ReadonlySet<string> {
  const seen = new Map<string, Map<string, Name>>();
  for (const t of rows) {
    const iban = normalizeIban(t.counterpartyIban);
    if (!iban || t.amountCents <= 0 || isUnnamedMobilePay(t) || !isPersonName(t.counterparty)) continue;
    const name = nameOf(t.counterparty ?? "");
    if (name.size < 2) continue;
    seen.set(iban, (seen.get(iban) ?? new Map()).set([...name].sort().join(" "), name));
  }
  return new Set([...seen].filter(([, names]) => unrelatedCount([...names.keys()].sort().map((key) => names.get(key)!)) >= POOLED_NAMES).map(([iban]) => iban));
}

/** The account number that tells a row's payer: none for wallet money that names no sender (the account is the wallet operator's), nor for a named row of an account in `pooled`: a row with no name keeps its account number. */
const ibanOf = (t: PayerRow, pooled: ReadonlySet<string>): string | null => {
  const iban = normalizeIban(t.counterpartyIban);
  return iban && !isUnnamedMobilePay(t) && !(pooled.has(iban) && nameOf(t.counterparty ?? "").size) ? iban : null;
};

/**
 * The payer of a row: `iban:<IBAN>`, else `name:<distinct folded words of the counterparty, sorted>`; null when it has
 * neither. Money from a pooled account (`pooledIbans`) or from the wallet with no sender named is known by its name, never
 * by the account of the many senders: the first by the sender's, the second by the wallet's (`WALLET_PAYER_KEY`).
 */
export function payerKeyOf(t: PayerRow, pooled: ReadonlySet<string> = NO_ACCOUNTS): string | null {
  const iban = ibanOf(t, pooled);
  if (iban) return `iban:${iban}`;
  const words = [...nameOf(payerNameOf(t))].sort();
  return words.length ? `name:${words.join(" ")}` : null;
}

/**
 * The payer of a row when the key identifies one: an account number or a name. A name key made only of the names of ways
 * to pay ("MobilePay", "Siirto", the stand-in key of unnamed wallet money) is the key of every such row at once, so it
 * tells no one person from another, whatever message the row carries.
 */
export function identifiedPayerKeyOf(t: PayerRow, pooled: ReadonlySet<string> = NO_ACCOUNTS): string | null {
  const key = payerKeyOf(t, pooled);
  if (!key || key.startsWith("iban:")) return key;
  // the key's words are sorted, so the name as the bank wrote it is read too
  return isPaymentMethodName(key.slice("name:".length)) || isPaymentMethodName(fold(payerNameOf(t)).trim()) ? null : key;
}

const nameOfKey = (key: string): Name => new Set(key.slice("name:".length).split(" "));

/** A word that is a company form ("Oy", "Ky") anywhere in the name: the words of a key are sorted, so not only at an end. */
const hasForm = (name: Name) => [...name].some((word) => hasPayeeForm(word));

/** The same words, or one person written two ways; never when either is a company ("Matti Meikalainen Kiinteistot Oy"). */
export function sameName(a: Name, b: Name): boolean {
  if (a.size === b.size && [...a].every((word) => b.has(word))) return true;
  return samePerson(a, b) && !hasForm(a) && !hasForm(b);
}

/**
 * One person, one key: the key `payerKeyOf` gives, except that the keys of one person's rows are one. A person whose rows
 * name them two ways ("Matti Meikalainen" and "Meikalainen Matti Juhani", or an account number on some rows and the
 * name alone on others) is one payer, so a question about their money is asked once with one name. The key kept is
 * the name key with the most rows, since a role stored under a name reaches the rows of that name whatever their
 * account number (`roleIn`). `sameName` is not transitive ("Matti Meikalainen" is in the names of two sons), so name
 * keys merge only when every pair of them matches, and an account number joins a group only when every name it is
 * written with matches every name of the group. Where that fails the keys stay apart: a question twice is better
 * than one answer given to two people. `rows` are the money in, and `pooled` is the context's one set of pooled accounts
 * (`pooledIbans`), so a row has one key in questions, answers, netting and the medians.
 */
export function payerKeysOf(rows: readonly PayerRow[], pooled: ReadonlySet<string>): (t: PayerRow) => string | null {
  const counts = new Map<string, number>();
  // the distinct names an account number key is written with, by key
  const written = new Map<string, Map<string, Name>>();
  for (const t of rows) {
    const key = payerKeyOf(t, pooled);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    const name = nameOf(payerNameOf(t));
    if (key.startsWith("iban:") && name.size) written.set(key, (written.get(key) ?? new Map()).set([...name].sort().join(" "), name));
  }
  const nameKeys = [...counts.keys()].filter((k) => k.startsWith("name:")).sort();
  // the name keys by word: only keys that share a word can be one person
  const byWord = new Map<string, string[]>();
  for (const key of nameKeys) for (const word of nameOfKey(key)) byWord.set(word, [...(byWord.get(word) ?? []), key]);
  // keys that match in pairs chain into a candidate group, which stands only when every pair in it matches
  const parent = new Map(nameKeys.map((key) => [key, key]));
  const find = (key: string): string => (parent.get(key) === key ? key : find(parent.get(key)!));
  for (const key of nameKeys) for (const word of nameOfKey(key)) for (const other of byWord.get(word) ?? []) if (other !== key && sameName(nameOfKey(key), nameOfKey(other))) parent.set(find(key), find(other));
  const candidates = new Map<string, string[]>();
  for (const key of nameKeys) candidates.set(find(key), [...(candidates.get(find(key)) ?? []), key]);
  const allMatch = (names: readonly Name[]) => names.every((a, i) => names.slice(i + 1).every((b) => sameName(a, b)));
  interface Group {
    keys: string[];
    names: Name[];
  }
  const groupOf = new Map<string, Group>();
  for (const keys of candidates.values()) {
    const whole = allMatch(keys.map(nameOfKey));
    for (const part of whole ? [keys] : keys.map((key) => [key])) {
      const group = { keys: part, names: part.map(nameOfKey) };
      for (const key of part) groupOf.set(key, group);
    }
  }
  for (const key of [...written.keys()].sort()) {
    const names = [...written.get(key)!.values()];
    // the groups the names of this account number's rows match: it joins only when there is one and every name fits
    const near = new Set<Group>();
    for (const name of names) for (const word of name) for (const other of byWord.get(word) ?? []) if (sameName(name, nameOfKey(other))) near.add(groupOf.get(other)!);
    const [group] = [...near];
    if (near.size === 1 && allMatch([...group!.names, ...names])) {
      group!.names.push(...names);
      groupOf.set(key, group!);
    }
  }
  // the key kept by a group: the name key with most rows, the first by order on a tie
  const kept = new Map<Group, string>();
  for (const group of new Set(groupOf.values())) kept.set(group, group.keys.reduce((best, key) => (counts.get(key)! > counts.get(best)! ? key : best)));
  return (t) => {
    const key = payerKeyOf(t, pooled);
    // a row with no name keeps its account number: an answer by name could never reach it
    const group = key === null || !nameOf(payerNameOf(t)).size ? undefined : groupOf.get(key);
    return group ? kept.get(group)! : key;
  };
}

const CONFLICT = "conflict";

/**
 * One scope's answer for a row: an IBAN answer first, then the name answers; two names that disagree leave none. Wallet
 * money that names no sender is keyed by the wallet (`WALLET_PAYER_KEY`), so its name answer comes first and an answer
 * given for the wallet operator's account before that key existed is the fallback.
 */
function roleIn(rows: readonly PayerRoleRow[], t: PayerRow): PayerRole | typeof CONFLICT | null {
  const iban = normalizeIban(t.counterpartyIban);
  const byIban = iban ? rows.find((r) => r.counterpartyKey === `iban:${iban}`)?.role : undefined;
  const wallet = isUnnamedMobilePay(t);
  if (byIban && !wallet) return byIban;
  const name = nameOf(payerNameOf(t));
  const roles = new Set(name.size ? rows.filter((r) => r.counterpartyKey.startsWith("name:") && sameName(nameOfKey(r.counterpartyKey), name)).map((r) => r.role) : []);
  if (roles.size > 1) return CONFLICT;
  return [...roles][0] ?? byIban ?? null;
}

/**
 * The answer that reaches rows like `t` for one member: the member's own answer, else the household's default. Two
 * answers of the member that disagree about the row leave no role (and no fall to the default): the question stands.
 * The direction and the row's own category are not looked at here.
 */
function answeredRole(roles: readonly PayerRoleRow[], t: PayerRow, memberId: string): PayerRole | null {
  const own = roleIn(roles.filter((r) => r.scope === "member" && r.userId === memberId), t);
  if (own) return own === CONFLICT ? null : own;
  const shared = roleIn(roles.filter((r) => r.scope === "household" && DEFAULT_ROLES.includes(r.role)), t);
  return shared === CONFLICT ? null : shared;
}

/** Whether the member (or the household) answered for the payer of the row, so no reading of the rest of the history decides it. */
export const isPayerAnswered = (t: PayerRow, payers: PayerInput | undefined): boolean => !!payers && answeredRole(payers.roles, t, payers.memberId) !== null;

type RoleRow = PayerRow & Pick<Transaction, "amountCents" | "categorySource">;

/** The unnamed MobilePay rows of a payer the member answered: the answer decides them, so pairing with a purchase leaves them. */
export function answeredWalletRows(rows: readonly (RoleRow & Pick<Transaction, "id">)[], payers: PayerInput | undefined): Set<string> {
  if (!payers?.roles.length) return new Set();
  const roleOf = resolver(payers.roles, payers.memberId);
  return new Set(rows.filter((t) => t.amountCents > 0 && isUnnamedMobilePay(t) && roleOf(t)).map((t) => t.id));
}

type MemberRow = PayerRow & Pick<Transaction, "amountCents" | "bookingDate" | "category" | "categorySource" | "isTransfer" | "reference">;

/** Money in that no rule placed anywhere else: from a person, or income nothing named. */
const looksLikePeople = (t: MemberRow): boolean => t.category === "p2p_in" || (t.category === "income" && t.categorySource === "default");
/** A row the household or pairing decided (set by hand, paired as a transfer or a return, passed through) says nothing of who the payer is. */
const isDecided = (t: MemberRow): boolean => DECIDED.has(t.categorySource) || t.categorySource === "user" || t.category === "pass_through";
/** Money out that reads as a payment to a person: no rule placed it as a bill or anything else, and it carries no reference number. */
const looksLikePayingPeople = (t: MemberRow): boolean => (t.category === "p2p" || t.category === "other") && !t.reference?.trim();
/** Money in whose text names rent or maintenance: a tenant's or a parent's payment, which membership never settles. */
const namesRentOrMaintenance = (t: MemberRow): boolean => {
  const text = fold(t.description ?? "");
  return isRent(text) || isMaintenanceText(text);
};

/**
 * The payers that are members of the household by what the rows show: a person (a name with no company form, in rows
 * that read as money from people) who pays steadily (`steadyBy`) and whom the household pays in `HOUSEHOLD_MEMBER_MONTHS`
 * months or more within the months of those steady payments. Their money moves both ways between members, so it needs no
 * question: `applyPayerRoles` reads them as `household` until the member answers the payer. Money out to them must read as
 * payments to a person too (a rent, a bill or a payment with a reference number is a bill, never between members), and a
 * payment that names rent or maintenance keeps the question. Returns whether a row's payer is one.
 */
export function householdMemberTest(rows: readonly MemberRow[], pooled: ReadonlySet<string>): (t: PayerRow) => boolean {
  const incoming = rows.filter((t) => t.amountCents > 0);
  const keyOf = payerKeysOf(incoming, pooled);
  const steady = steadyBy(incoming.filter((t) => !isUnnamedMobilePay(t)), keyOf);
  const rawKeys = new Map<string, Set<string>>();
  const byPayer = new Map<string, MemberRow[]>();
  for (const t of incoming) {
    const [key, raw] = [keyOf(t), payerKeyOf(t, pooled)];
    if (!key || !raw || key === WALLET_PAYER_KEY) continue;
    rawKeys.set(key, (rawKeys.get(key) ?? new Set()).add(raw));
    const list = byPayer.get(key) ?? [];
    list.push(t);
    byPayer.set(key, list);
  }
  const paidTo = new Map<string, MemberRow[]>();
  for (const t of rows) {
    const key = t.amountCents < 0 && !t.isTransfer ? payerKeyOf(t, pooled) : null;
    if (!key) continue;
    const list = paidTo.get(key) ?? [];
    list.push(t);
    paidTo.set(key, list);
  }
  const members = new Set<string>();
  for (const [key, list] of byPayer) {
    // the rows not decided otherwise read as money from people, under a person's name
    const read = list.filter((t) => !isDecided(t));
    const named = list.some((t) => nameOf(payerNameOf(t)).size >= 2);
    const months = list.map((t) => monthOf(t.bookingDate)).sort();
    const paid = [...rawKeys.get(key)!].flatMap((raw) => paidTo.get(raw) ?? []);
    const monthsPaid = new Set(paid.map((t) => monthOf(t.bookingDate)).filter((m) => m >= months[0]! && m <= months.at(-1)!));
    const paidOften = monthsPaid.size >= HOUSEHOLD_MEMBER_MONTHS && paid.every(looksLikePayingPeople);
    if (steady.has(key) && named && paidOften && read.length > 0 && read.every(looksLikePeople) && !list.some(namesRentOrMaintenance) && list.every((t) => isPersonName(t.counterparty))) members.add(key);
  }
  return (t) => {
    const key = keyOf(t);
    return key !== null && members.has(key);
  };
}

/**
 * The resolver behind `payerRoleOf`, deciding each distinct payer once. `member`: a payer nobody answered who is a member of
 * the household by the rows; `coHolder`: a row of money between the user and another holder of their accounts, a member too.
 */
function resolver<R extends RoleRow>(roles: readonly PayerRoleRow[], memberId: string, member?: (t: R) => boolean, coHolder?: (t: R) => boolean): (t: R) => PayerRole | null {
  const memo = new Map<string, { answered: PayerRole | null; member: boolean }>();
  return (t) => {
    // a category set by hand stays: no role for the row
    if (t.categorySource === "user" || t.amountCents === 0) return null;
    const key = `${t.counterpartyIban ?? ""}\u0000${payerNameOf(t)}`;
    let payer = memo.get(key);
    if (!payer) memo.set(key, (payer = { answered: answeredRole(roles, t, memberId), member: member?.(t) ?? false }));
    const role = payer.answered ?? (payer.member || coHolder?.(t) ? "household" : null);
    // a role acts on money in only, but a household member's: what is paid to the same counterparty is never moved by another role
    return t.amountCents < 0 && role !== "household" ? null : role;
  };
}

/**
 * The ids of the rows that are money between members of the household, which `applyPayerRoles` reads as a transfer: its
 * payer is answered or shown as a member (`householdMemberTest`), or it is a co-holder's money (`coHolder`). `rows` are
 * the rows about to be paired.
 */
export function householdMoneyOf(rows: readonly Transaction[], payers: PayerInput | undefined, coHolder: (t: Transaction) => boolean, history?: PayerHistory): Set<string> {
  if (!payers) return new Set();
  const roleOf = resolver(payers.roles, payers.memberId, householdMemberTest(rows, (history ?? payerHistoryOf(rows)).pooled), coHolder);
  return new Set(rows.filter((t) => roleOf(t) === "household").map((t) => t.id));
}

/**
 * The role that applies to a row in `memberId`'s view, or null. A row whose category the user set by hand has none, and
 * so has money out: a role acts on money in only, but `household`, which acts on both.
 */
export const payerRoleOf = (roles: readonly PayerRoleRow[], t: RoleRow, memberId: string): PayerRole | null => resolver(roles, memberId)(t);

/** The category a row of `category` has under `role`: the one table of what a role does. Pay stays a benefit when it read as one. */
export function categoryUnderRole(role: PayerRole, category: string): string {
  switch (role) {
    case "pay":
      return category === "benefits" ? "benefits" : "salary";
    case "sales":
      return "sales";
    case "own_money":
    case "household":
      return "transfer";
    case "gift":
    case "cost_share":
      return "p2p_in";
  }
}

/** A sum more than the steady band from the payer's median: a payback or a gift among the shares, so no role guesses it. */
export const isOffMedian = (cents: number, typical: number): boolean => Math.abs(cents - typical) > Math.abs(typical) * STEADY_BAND;

/** A person's name: no company form in it, and not the name of a way to pay ("E-LASKU", "MOB.PAY"). A row with no name says nothing and passes. */
export const isPersonName = (counterparty: string | null): boolean => !hasForm(nameOf(counterparty ?? "")) && !isPaymentMethodName(fold(counterparty ?? "").trim());

/** A refund stays a refund under every role: a refund word's category, or money in on a spending category (not the person's own `p2p`). */
const isRefund = (t: Pick<Transaction, "category" | "amountCents">): boolean => t.amountCents > 0 && (t.category === "reimbursements" || (t.category !== "p2p" && ["expense", "debt"].includes(getCategory(t.category).kind)));

/** The payers whose money in is steady (see `steadyBy`), each with its median: the rows of the whole history, whatever their category, keyed as `pooled` says. */
export const steadyPayers = (rows: readonly Pick<Transaction, "counterparty" | "counterpartyIban" | "amountCents" | "bookingDate">[], pooled: ReadonlySet<string>): Map<string, number> =>
  steadyBy(rows.filter((t) => t.amountCents > 0), (t) => payerKeyOf(t, pooled));

/** The pooled accounts and the medians of the money in, read from the same rows, so a payer has one key in both. */
export interface PayerHistory {
  pooled: ReadonlySet<string>;
  steady: ReadonlyMap<string, number>;
}

export function payerHistoryOf(rows: readonly (Pick<Transaction, "counterparty" | "counterpartyIban" | "amountCents" | "bookingDate"> & Partial<Pick<Transaction, "description">>)[]): PayerHistory {
  const pooled = pooledIbans(rows);
  return { pooled, steady: steadyPayers(rows, pooled) };
}

/** What pairing decided before the roles: a transfer leg, a return, a card bill. */
const DECIDED = new Set(["transfer", "match"]);

/**
 * Last step of the run, after the returns: each row of a payer with a role takes the role's category and the source
 * `payer`. In this order the first that applies decides: a category set by hand, the member's own rules, what pairing
 * decided (a transfer leg, a card bill, a return with both its rows), a refund, then the role. `locked`: the rows of the member's
 * own rules and both rows of every return. For a steady payer with `cost_share` or `gift`, a
 * row more than the band from the payer's median keeps today's reading. Changes `next` in place. A payer nobody answered
 * is read as `household` when the rows show a member of the household (`householdMemberTest`), and so is money between the
 * user and another holder of their accounts (`coHolder`); an answer for the payer decides first.
 * `history`: the medians and the pooled accounts of the whole history when `next` is only some of its rows (one
 * merchant's); else read from `next`.
 * MobilePay money that names no sender and is answered as shares of shared purchases (`cost_share`) is no income: it
 * nets against the category of the nearest household purchase in the 14 days before it, else against "other". Returns
 * those rows' purchase ids (null: none found), for the panel; the rows then read other rows, so the run is the full one.
 * Money from a named person nobody answered for and who is no member is read row by row, with no question: a row that pays
 * for a shared purchase of the 14 days before it, not one in Muut menot or Rahapelit (`isPaymentFor`), nets against that purchase's category and is listed in
 * the result; any other row keeps its category (money from people).
 */
export function applyPayerRoles(next: readonly Transaction[], locked: ReadonlySet<string>, payers: PayerInput | undefined, history?: PayerHistory, coHolder?: (t: Transaction) => boolean): Map<string, string | null> {
  const shares = new Map<string, string | null>();
  if (!payers) return shares;
  const { pooled, steady } = history ?? payerHistoryOf(next);
  const roleOf = resolver(payers.roles, payers.memberId, householdMemberTest(next, pooled), coHolder);
  let purchases: { id: string; day: number; cents: number; category: string }[] | undefined;
  for (const t of next) {
    if (locked.has(t.id) || DECIDED.has(t.categorySource) || t.isTransfer || t.category === "card_bill" || isRefund(t)) continue;
    const role = roleOf(t);
    const ofPerson = !role && t.category === "p2p_in" && t.categorySource !== "user" && t.amountCents > 0 && !isUnnamedMobilePay(t) && nameOf(t.counterparty ?? "").size > 0 && isPersonName(t.counterparty);
    if (!role && !ofPerson) continue;
    if (ofPerson || (role === "cost_share" && t.amountCents > 0 && isUnnamedMobilePay(t))) {
      purchases ??= next
        .filter((p) => p.amountCents < 0 && !p.isTransfer && p.categorySource !== "transfer" && getCategory(p.category).kind === "expense" && isSharedPurchase(p.category))
        .map((p) => ({ id: p.id, day: dayNumber(p.bookingDate), cents: -p.amountCents, category: p.category }));
      const purchase = nearestPurchase(ofPerson ? purchases.filter((p) => p.category !== "other" && p.category !== "gambling" && isPaymentFor(t.amountCents, p.cents)) : purchases, { id: t.id, day: dayNumber(t.bookingDate), cents: t.amountCents });
      if (ofPerson && !purchase) continue;
      Object.assign(t, { category: purchases.find((p) => p.id === purchase?.id)?.category ?? "other", categorySource: "payer", isTransfer: false });
      shares.set(t.id, purchase?.id ?? null);
      continue;
    }
    if (!role) continue;
    if ((role === "cost_share" || role === "gift") && t.amountCents > 0) {
      const typical = steady.get(payerKeyOf(t, pooled) ?? "");
      if (typical !== undefined && isOffMedian(t.amountCents, typical)) continue;
    }
    Object.assign(t, { category: categoryUnderRole(role, t.category), categorySource: "payer", isTransfer: role === "own_money" || role === "household" });
  }
  return shares;
}
