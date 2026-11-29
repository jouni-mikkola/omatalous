/**
 * Tarkistettavat without React: the items GET /api/review sends, what each one asks in the page's words, and the sitting
 * (at most `SITTING` items, then "Tältä kerralta riittää"). The page draws what these return.
 */
import { addMonths, fold, type LoanKind, monthOf, type PayerRole, type UnresolvedReason } from "@banking/core";
import { KIND_LABEL } from "../components/loans/labels.ts";
import { PAYER_ROLE_LABEL, WALLET_ROLE_LABEL } from "../components/questions.ts";
import { date, dateTime, money } from "../format.ts";
import { ageText } from "../open-sync.ts";
import { t, tn } from "../text.ts";
import { isBalancesItem, loanGain, type LoanDriftItem, type LoanTermsListItem } from "./review-loan-items.ts";
import type { SyncFailingItem } from "./review-sync-item.ts";

export interface Base {
  id: string;
  /** The money at stake over a year, positive: the queue's order. */
  cents: number;
  /** Money rides on it but little: it comes last and the header's mark leaves it out (the server's `SMALL_QUESTION_CENTS`). */
  small?: true;
  /** The item's own rows, newest first, as the server picked them: the page shows them as they are. */
  rows?: ItemRow[];
  /** How many rows the item counts; `rows` holds the newest of them. */
  rowCount?: number;
}

/** A row of an item: the payee's display name, and the bank's own text to read beside it. */
interface ItemRow {
  id: string;
  date: string;
  cents: number;
  name: string;
  text: string;
}

interface PayeeItem extends Base {
  kind: "payee_out" | "payee_in";
  merchant: string;
  names?: string[]; // every spelling the question covers
  count: number;
  lastDate: string;
  service?: string;
  /** The categories offered first: the guess when there is one, then the household's most used on this side. */
  picks: string[];
  /** The app's guess and why, when its evidence is strong enough; the household decides. */
  guess?: { category: string; reason: string };
}

export interface PayerItem extends Base {
  kind: "payer";
  key: string;
  merchant: string;
  count: number;
  lastDate: string;
  options: PayerRole[];
  proposal: PayerRole | null;
  wallet?: true;
}

interface SplitItem extends Base {
  kind: "split";
  accountId: string;
  accountName: string;
  question: "in";
  key: string;
  label: string;
}

/** `reason` is why the series is asked about: its price rose (`price`), it began lately (`since`) or it has run long with no answer. Absent from an older server, which sent only the last. */
interface SubscriptionItem extends Base {
  kind: "subscription";
  reason?: "price" | "new" | "quiet";
  price?: { fromCents: number; toCents: number; date: string };
  since?: string;
  seriesId: string;
  subject: string;
  merchant: string;
  monthlyCents: number;
  lastDate: string;
}

/** Whether the household has a home loan: Lisää asuntolaina opens the home-loan form in place, Ei asuntolainaa is the mark `question:mortgage`. */
interface MortgageItem extends Base {
  kind: "mortgage";
}

/** Money a merchant may owe back: a charge made twice, or one after Lopetettu. `askedOn` is the day the refund was asked, when it has not come; `subject` is the alert's mark. */
interface MoneyBackItem extends Base {
  kind: "money_back";
  merchant: string;
  reason: "double" | "cancelled";
  count: number;
  lastDate: string;
  askedOn: string | null;
  subject: string;
}

/** An account whose rows do not add up to the bank's balances over its newest stretch: `cents` is what they differ by. It goes when the rows add up again. */
interface BalanceItem extends Base {
  kind: "balance";
  accountId: string;
  accountName: string;
  fromDay: string;
  toDay: string;
  bankCents: number;
  rowsCents: number;
}

/** A card of the member's own with no balance: the figure Käytettävissä palkkapäivään waits for it. It goes when the card has a balance. */
interface CardBalanceItem extends Base {
  kind: "card_balance";
  accountId: string;
  accountName: string;
  /** Set when the card's balance is in another currency: the app counts in euros only. */
  currency?: string;
}

/**
 * Cards whose payer the rows do not show. `cents` is the debt that rests on it, `subjects` the marks, one per card, that set
 * the notice aside for these cards. It is no question: the answers are the bank connections and the marks.
 */
interface UnresolvedItem extends Base {
  kind: "unresolved";
  reason: UnresolvedReason;
  names: string[];
  subjects: string[];
}

/** A bank consent that ended (`daysLeft` null) or ends soon: the bank is connected again in Asetukset. */
interface ConsentItem extends Base {
  kind: "consent";
  connection: string;
  institution: string;
  daysLeft: number | null;
  accounts: string[];
}

/** A bill whose charge did not come: it goes when the charge comes, when the series is marked Lopetettu (mark `cancelled` on `subject`) or Tulee vielä is said for this due day (`in_use` on `comingSubject`). */
interface BillItem extends Base {
  kind: "bill";
  seriesId: string;
  subject: string;
  comingSubject: string;
  merchant: string;
  dueDate: string;
}

/** A row with no payee name: a category for the one row (PATCH /api/transactions/:id). */
interface RowItem extends Base {
  kind: "row";
  rowId: string;
  side: "out" | "in";
  date: string;
  picks: string[];
}

/** A question of an add-on module: each choice is an answer sent to a route under /api, or a link to a page of the app. */
interface ExtensionItem extends Base {
  kind: "extension";
  type: string;
  title: string;
  question: string;
  detail?: string;
  date?: string;
  guess?: string;
  choices: ({ id: string; label: string } & ({ answer: { method: "PUT" | "POST"; path: string; body: unknown } } | { href: string }))[];
}

/** A member whose temporary password has stood over a week; the admin changes it or removes the account in Asetukset > Jäsenet. */
interface TemporaryPasswordItem extends Base {
  kind: "temporary_password";
  userId: string;
  name: string;
}

/** An account's bank data is old enough that the person must connect again; it goes when the account is up to date. */
interface FetchItem extends Base {
  kind: "fetch";
  accountName: string;
  /** When the account was last fetched. */
  at: string;
  ageMs: number;
  /** The bank itself asks the person to act at the bank. */
  bankAsks: boolean;
}

export type ReviewItem = PayeeItem | PayerItem | LoanTermsListItem | SplitItem | SubscriptionItem | MortgageItem | LoanDriftItem | MoneyBackItem | BalanceItem | CardBalanceItem | ConsentItem | BillItem | RowItem | UnresolvedItem | ExtensionItem | TemporaryPasswordItem | FetchItem | SyncFailingItem;

/** The queue with the item a link names (`#/review?item=loan-terms`) first; an id the queue lacks changes nothing. */
export function linkedFirst(items: readonly ReviewItem[], id: string | null): ReviewItem[] {
  // `loan-terms` names the question of the balances form if there is one, else the first list: a debt's own id, `loan-terms:<debt>`, names the item that holds the debt
  const linked =
    id === null
      ? undefined
      : (items.find((i) => i.id === id) ??
        (id === "loan-terms" ? (items.find(isBalancesItem) ?? items.find((i) => i.kind === "loan_terms_list")) : items.find((i) => i.kind === "loan_terms_list" && i.debts.some((d) => `loan-terms:${d.id}` === id))));
  return linked ? [linked, ...items.filter((i) => i !== linked)] : [...items];
}

export interface ReviewAnswer {
  items: ReviewItem[];
}

/** Items in one sitting (RES1: a finite inbox of 25). After them the page says it is enough for now. */
export const SITTING = 25;

/** What the sitting has gone through: the ids answered and the ids passed with Ohita. */
export interface Sitting {
  answered: readonly string[];
  skipped: readonly string[];
}

export const NEW_SITTING: Sitting = { answered: [], skipped: [] };

export type SittingView =
  | { state: "item"; item: ReviewItem; position: number; of: number; smallLeft: number }
  | { state: "enough"; left: number }
  | { state: "skipped"; left: number }
  | { state: "empty" };

/**
 * The kinds this page has a card for. An item of a kind that is not here (the `input` an older server asked a tip's
 * number with, or a newer server's) is left out, since the words below have nothing to say of it.
 */
const KINDS: Record<ReviewItem["kind"], true> = { payee_out: true, payee_in: true, payer: true, loan_terms_list: true, split: true, subscription: true, mortgage: true, loan_drift: true, money_back: true, balance: true, card_balance: true, consent: true, bill: true, row: true, unresolved: true, extension: true, temporary_password: true, fetch: true, sync_failing: true };
const hasCard = (item: { kind: string }): boolean => Object.hasOwn(KINDS, item.kind);

export type GroupId = "debts" | "merchants" | "payers" | "banks" | "bills" | "other" | "small";

/** The order of the landing list. */
export const GROUP_IDS: readonly GroupId[] = ["debts", "merchants", "payers", "banks", "bills", "other", "small"];

const GROUP_OF_KIND: Record<ReviewItem["kind"], Exclude<GroupId, "small">> = { loan_terms_list: "debts", loan_drift: "debts", mortgage: "debts", card_balance: "debts", payee_out: "merchants", payee_in: "merchants", row: "merchants", payer: "payers", split: "payers", unresolved: "payers", consent: "banks", fetch: "banks", balance: "banks", bill: "bills", subscription: "bills", money_back: "bills", extension: "other", temporary_password: "other" };

/** The group an item is listed in on the landing; the small questions are one group of their own. */
export const groupOf = (item: ReviewItem): GroupId => (item.small ? "small" : GROUP_OF_KIND[item.kind]);

/** The groups that have open items, in landing order, each with its count and the money at stake over a year. */
export function reviewGroups(items: readonly ReviewItem[], sitting: Sitting): { id: GroupId; count: number; cents: number }[] {
  const open = openItems(items, sitting);
  return GROUP_IDS.map((id) => {
    const own = open.filter((i) => groupOf(i) === id);
    return { id, count: own.length, cents: own.reduce((sum, i) => sum + i.cents, 0) };
  }).filter((g) => g.count > 0);
}

/** The items still open: the queue without what this sitting has answered. The page's place line counts these. */
export const openItems = (items: readonly ReviewItem[], sitting: Sitting) => items.filter((i) => hasCard(i) && !sitting.answered.includes(i.id));

/**
 * Where the sitting stands. An answered item is gone from the queue as soon as the page knows it, also before the queue
 * is read again; a skipped one (Ohita, or En tiedä where a question has it) waits for the next sitting. The count is of the items still open, skipped ones too, so it does not dip when a question is skipped.
 */
export function sittingView(items: readonly ReviewItem[], sitting: Sitting): SittingView {
  const open = openItems(items, sitting);
  const seen = sitting.answered.length + sitting.skipped.length;
  if (open.length === 0) return { state: "empty" };
  if (seen >= SITTING) return { state: "enough", left: open.length };
  const ahead = open.filter((i) => !sitting.skipped.includes(i.id));
  if (ahead.length === 0) return { state: "skipped", left: open.length };
  // of the large questions as the sitting met them, the number the header's mark started from; the small ones are counted apart (`smallLeft`)
  return { state: "item", item: ahead[0]!, position: seen + 1, of: sitting.answered.length + open.filter((i) => !i.small).length, smallLeft: open.filter((i) => i.small).length };
}

/** The small line over the item: what kind of thing it is. */
export function eyebrow(item: ReviewItem): string {
  switch (item.kind) {
    case "payee_out":
      return t("set.ri.unclassified_expense");
    case "payee_in":
      return t("set.ri.unclassified_income");
    case "payer":
      return t("set.ri.money_received");
    case "loan_drift":
      return t("set.ri.loan");
    case "loan_terms_list":
      return t("set.ri.debts");
    case "extension":
      return t("set.ri.add_on");
    case "temporary_password":
      return t("set.ri.members");
    case "money_back":
      return t(item.reason === "double" ? "set.ri.money_back_double" : "set.ri.money_back_cancelled");
    case "split":
      return t("set.ri.joint_account_account", { account: item.accountName });
    case "subscription":
      return item.reason === "price" && item.price ? t("set.ri.price_rose") : item.reason === "new" && item.since ? t("set.ri.new_charge") : t("set.ri.subscription");
    case "mortgage":
      return t("set.ri.housing");
    case "balance":
      return t("set.ri.balance");
    case "card_balance":
      return t("set.ri.card_balance");
    case "consent":
    case "fetch":
    case "sync_failing":
      return t("set.ri.bank_connection");
    case "unresolved":
      return t("set.ri.unresolved");
    case "bill":
      return t("set.ri.missed_bill");
    case "row":
      return item.side === "in" ? t("set.ri.unclassified_income") : t("set.ri.unclassified_expense");
  }
}

/** Who or what the item is about, the name beside its mark. */
export function nameOf(item: ReviewItem): string {
  switch (item.kind) {
    case "payee_out":
      return item.service ?? item.merchant;
    case "payee_in":
    case "subscription":
    case "money_back":
      return item.merchant;
    case "payer":
      return item.wallet ? "MobilePay" : item.merchant;
    case "loan_terms_list":
      // a lone debt names its card; the list of several, the balances form and a list with no debt are "Lainat ja kortit"
      return (item.debts.length === 1 && !isBalancesItem(item) ? item.debts[0]?.name : undefined) ?? t("set.ri.loans_and_cards");
    case "loan_drift":
      return item.name;
    case "split":
      return item.label;
    case "mortgage":
      return t("set.ri.home_loan");
    case "balance":
    case "card_balance":
      return item.accountName;
    case "unresolved":
      return item.names.join(", ");
    case "extension":
      return item.title;
    case "temporary_password":
      return item.name;
    case "consent":
      return item.institution;
    case "fetch":
    case "sync_failing":
      return t("set.sync.fetches");
    case "bill":
      return item.merchant;
    case "row":
      return t("set.ri.row_without_name");
  }
}

/** A person's money gets the plain disc of a person, not a brand's tint: a payer the app would offer "Omaa rahaa", a shared account's payer. */
function isPerson(item: ReviewItem): boolean {
  return (item.kind === "payer" && !item.wallet && item.options.includes("own_money")) || item.kind === "split";
}

/**
 * What the item's mark takes as `person`: true for a person's money, false for a debt, card, account or bank, whose
 * name is an institution's or the household's own and never a person's, and undefined for every other name (a payee, a
 * member, a bill's merchant), which the mark's own check reads so a person is never shown as a brand.
 */
export function personOf(item: ReviewItem): boolean | undefined {
  if (isPerson(item)) return true;
  return ["loan_terms_list", "loan_drift", "mortgage", "balance", "card_balance", "consent", "fetch", "sync_failing"].includes(item.kind) ? false : undefined;
}

/** The question itself, the page's heading for the item. */
export function questionOf(item: ReviewItem): string {
  switch (item.kind) {
    case "payee_out":
      return item.service ? t("set.ri.what_did_these_payments_go") : t("set.ri.which_category_do_these_payments");
    case "payee_in":
      return t("set.ri.what_is_this_income");
    case "payer":
      return t("set.ri.what_are_these_payments");
    case "loan_terms_list":
      // a lone debt, or the debts of the balances form, say what the answer gives; the list of several asks to complete the loans
      return loanGain(item.debts.length === 1 || isBalancesItem(item) ? item.debts[0] : undefined);
    case "extension":
      return item.question;
    case "temporary_password":
      return t("set.ri.temporary_password_question");
    case "split":
      return t("set.ri.whose_money_was_this");
    case "subscription":
      // a charge that began lately has not run long enough to ask whether it is "still" used
      if (item.reason === "price" && item.price) return t("set.ri.is_the_price_right");
      return item.reason === "new" && item.since ? t("set.ri.is_the_subscription_in_use") : t("set.ri.is_the_subscription_still_in");
    case "loan_drift":
      return t("set.ri.loan_drift_question");
    case "mortgage":
      return t("set.ri.do_you_have_a_home");
    case "balance":
      return t("set.ri.is_a_row_missing");
    case "card_balance":
      return t(item.currency ? "set.ri.card_balance_other_currency" : "set.ri.card_balance_missing");
    case "consent":
      return item.daysLeft === null ? t("set.ri.the_connection_has_ended") : t("set.ri.the_connection_is_ending");
    case "money_back":
      return t(item.reason === "double" ? "set.ri.money_back_double_question" : "set.ri.money_back_cancelled_question");
    case "unresolved":
      return t("set.ri.unresolved_card_payer_unseen");
    case "bill":
      return t("set.ri.is_the_bill_still_coming");
    case "fetch":
    case "sync_failing":
      return t(item.kind === "fetch" ? "sync.stale" : "sync.failing");
    case "row":
      return item.side === "in" ? t("set.ri.what_is_this_income") : t("set.ri.which_category_does_this_payment");
  }
}

/** The item's figure and the line under it. */
export function figureOf(item: ReviewItem): { text: string; unit?: string; line: string } {
  switch (item.kind) {
    case "payee_out":
    case "payee_in":
    case "payer":
      // the sum of the rows of the last 365 days: one payment, or a few weeks of history, would read as a year's figure with "vuodessa"
      return { text: money(item.cents), unit: t("set.ri.in_total"), line: tn(item.count, "set.ri.payments_year_one", "set.ri.payments_year_many", { last: date(item.lastDate) }) };
    case "loan_terms_list":
      // the totals are in the list itself, read again after each save; a figure here would stay as the queue was first read
      return { text: "", line: "" };
    case "split":
      return { text: money(item.cents), unit: t("set.ri.in_total"), line: "" };
    case "subscription": {
      // a rise says the old and the new charge (its `cents` may be what the rise adds, so no year is told), a new charge its first day
      const line =
        item.reason === "price" && item.price
          ? t("set.ri.before_amount_from_date_now", { before: money(item.price.fromCents), date: date(item.price.date), now: money(item.price.toCents) })
          : item.reason === "new" && item.since
            ? t("set.ri.amount_a_year_first_date", { amount: money(item.cents), date: date(item.since) })
            : t("set.ri.amount_a_year_last_date", { amount: money(item.cents), date: date(item.lastDate) });
      return { text: money(item.monthlyCents), unit: t("set.ri.a_month"), line };
    }
    case "loan_drift":
      return { text: money(item.paidCents), unit: t("set.ri.loan_drift_unit"), line: t("set.ri.loan_drift_line", { date: date(item.date), expected: money(item.expectedCents) }) };
    case "money_back": {
      const line = item.askedOn ? t("set.ri.money_back_asked", { date: date(item.askedOn) }) : item.reason === "double" ? t("set.ri.money_back_double_line", { count: item.count, last: date(item.lastDate) }) : tn(item.count, "set.ri.money_back_cancelled_one", "set.ri.money_back_cancelled_many", { last: date(item.lastDate) });
      return { text: money(item.cents), unit: t("set.ri.money_back_unit"), line };
    }
    case "mortgage":
      return { text: "", line: "" };
    case "extension":
      return { text: "", line: [item.detail, item.date ? date(item.date) : null].filter(Boolean).join(" · ") };
    case "temporary_password":
      return { text: "", line: t("set.ri.temporary_password_gain") };
    case "balance":
      return { text: money(item.cents), unit: t("set.ri.difference"), line: t("set.ri.balance_changed_rows_add_up", { from: date(item.fromDay), to: date(item.toDay), bank: money(item.bankCents), rows: money(item.rowsCents) }) };
    case "card_balance":
      return { text: money(item.cents), unit: t("set.ri.in_total"), line: item.currency ? t("set.ri.card_balance_other_currency_needed", { name: item.accountName, currency: item.currency }) : t("set.ri.card_balance_needed") };
    case "consent":
      return {
        text: money(item.cents),
        // also the rows of the last 365 days, however long the bank has been connected
        unit: t("set.ri.in_total"),
        line: item.daysLeft === null ? t("set.ri.consent_ended_accounts", { accounts: item.accounts.join(", ") }) : tn(item.daysLeft, "set.ri.consent_ends_one", "set.ri.consent_ends_many", { accounts: item.accounts.join(", ") }),
      };
    case "unresolved":
      return { text: money(item.cents), unit: t("set.ri.in_total"), line: t("set.ri.unresolved_card_unseen_line", { sum: money(item.cents), names: item.names.join(", ") }) };
    case "bill":
      return { text: money(item.cents), line: t("set.ri.the_bill_was_expected_on", { date: date(item.dueDate) }) };
    case "sync_failing": return { text: "", line: t("sync.failing_line", { stamp: dateTime(item.at) }) };
    case "fetch":
      // no sum: the account and its age, and when it was last fetched
      return { text: "", line: [t(item.bankAsks ? "sync.action_bank" : "sync.action", { name: item.accountName, age: ageText(item.ageMs) }), dateTime(item.at)].join(" · ") };
    case "row":
      return { text: money(item.cents), line: date(item.date) };
  }
}

/** The kinds a credit of unknown kind is asked as. */
const CREDIT_KINDS: readonly LoanKind[] = ["card", "credit_line", "consumer"];

/** A choice of a button: its label, and whether it is the app's guess (drawn first, marked Ehdotus). */
export interface Choice<T> {
  value: T;
  label: string;
  guess: boolean;
}

const guessFirst = <T>(choices: Choice<T>[]): Choice<T>[] => [...choices.filter((c) => c.guess), ...choices.filter((c) => !c.guess)];

/** A payer's roles, the proposal first. */
export function payerChoices(item: PayerItem): Choice<PayerRole>[] {
  const label = (role: PayerRole) => (item.wallet ? (WALLET_ROLE_LABEL[role] ?? PAYER_ROLE_LABEL[role]) : PAYER_ROLE_LABEL[role]);
  return guessFirst(item.options.map((role) => ({ value: role, label: label(role), guess: role === item.proposal })));
}

/** The kind of a credit the rows tell no kind of: one of three, none of them a guess. A loan the rows name keeps that kind, changed at the loan's own form. */
export function creditKindChoices(): Choice<LoanKind>[] {
  return CREDIT_KINDS.map((kind) => ({ value: kind, label: KIND_LABEL[kind], guess: false }));
}

/**
 * The bank's text of a row when a person can read it: it holds a word of letters alone. A reference of digits and codes
 * ("10452006790977609253 20260929258873C69449") tells nothing under a row and is left to the row's own details in Tapahtumat.
 */
export const readableText = (text: string): string | null => (/(^|\s)\p{L}{2,}(\s|$)/u.test(text) ? text : null);

/** The line at the end of a sitting, and of an empty queue. */
export const leftText = (left: number): string => (left === 1 ? t("set.ri.one_left") : t("set.ri.n_left", { left }));

/** The most payments a plan may have left, as the answer is checked. */
export const MAX_PLAN_PAYMENTS = 120;

/** The month of a plan's last payment when `left` payments follow the latest one; null for a count that is no whole number from 1 to 120. */
export function planEnd(item: { lastDate: string }, left: string): string | null {
  const count = Number(left.trim());
  return left.trim() !== "" && Number.isInteger(count) && count >= 1 && count <= MAX_PLAN_PAYMENTS ? addMonths(monthOf(item.lastDate), count) : null;
}

/** The categories a payee may take, as the old picker offered them: money out any but Muut menot, money in only the income ones. */
export function offeredCategories<C extends { id: string; kind: string }>(categories: readonly C[], incomeOnly: boolean): C[] {
  return categories.filter((c) => (incomeOnly ? c.kind === "income" : c.id !== "other"));
}

/** The categories whose name holds the search, in their report groups, in the order the list gives them. */
export function groupCategories<C extends { label: string; group: string }>(categories: readonly C[], search: string): [string, C[]][] {
  const wanted = fold(search.trim());
  const groups = new Map<string, C[]>();
  for (const c of categories) if (!wanted || fold(c.label).includes(wanted) || fold(c.group).includes(wanted)) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  return [...groups];
}
