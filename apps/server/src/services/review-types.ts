/**
 * The items of Tarkistettavat's queue as the server sends them, and the shape of a source of questions (review.ts).
 */
import type { buildQuestions, GuessCandidate } from "@banking/core";
import type { ExtensionQuestion } from "../extensions.ts";
import type { Services } from "./context.ts";
import type { FetchItem, SyncFailingItem } from "./review-fetch.ts";
import type { SetupItem } from "./setup.ts";
import type { LoanDriftItem, LoanTermsListItem } from "./review-loan-terms.ts";
import type { MoneyBackItem } from "./review-money-back.ts";
import type { OwnView } from "./review-own.ts";
import type { UnresolvedItem } from "./review-unresolved.ts";

type Asked = ReturnType<typeof buildQuestions>["items"][number];
type PayeeAsked = Extract<Asked, { kind: "payee_out" | "payee_in" }>;
type PayerAsked = Extract<Asked, { kind: "payer" }>;

/**
 * What every item carries: an id unique in the queue, the money at stake over a year (positive, the queue's order), and
 * the item's own rows, newest first: exactly the rows its figure counts, so the page filters and adds nothing.
 */
interface Base {
  id: string;
  cents: number;
  rows?: ItemRow[];
  /** How many rows the item shows in all (a payee's refunds among them); `rows` holds the newest `ROWS` of them. */
  rowCount?: number;
}

/** A row as the card shows it: the payee's display name, and the bank's own text to read beside it. */
interface ItemRow {
  id: string;
  date: string;
  cents: number;
  name: string;
  text: string;
}


/**
 * A payee of Muut menot or Muut tulot: a category for it (POST /api/rules) or "Älä kysy tästä enää" (mark `question:payee:`).
 * `picks` are the categories the payee may be (`payeeGuesser`, core payee-guess.ts), the guess first when there is one;
 * a payee that may be a person is offered the category of payments to people, and one with no evidence none. A benefit
 * wallet (`benefit`) is asked what the benefit goes to: lunch, sport or culture.
 */
type PayeeItem = Base & Omit<PayeeAsked, "cents" | "rowIds"> & { picks: string[]; guess?: Pick<GuessCandidate, "category" | "reason">; benefit?: true };

/** Money from a payer no role answers: PUT /api/payer-roles. `proposal` is the app's guess. */
type PayerItem = Base & Omit<PayerAsked, "cents" | "offMedianCents" | "rowIds">;

/**
 * Money on a shared account nobody said whose it was (PUT /api/accounts/:id/answers), asked only when the rows tell no
 * member (core `cashOwners`, the IBAN and the name of the payer). A split exists only when a member said it, so the page
 * offers the users, "Yhteistä" and "En tiedä" alike. `cash`: every row of the question is a deposit into a cash machine.
 */
interface SplitItem extends Base {
  kind: "split";
  accountId: string;
  accountName: string;
  question: "in";
  key: string;
  /** The payer's name. */
  label: string;
  cash?: true;
}

/**
 * A regular charge to decide on, Käytössä or Lopetettu (mark on `subject`), one item a series whatever it has to say.
 * `reason` is why it is asked: its price rose (`price`: the old and the new charge and the day of the change), it began
 * lately (`since`: its first charge), or it is small and has run half a year with no mark (`quiet`). A series with more
 * than one of these is asked once, by the first of them, and carries the figures of each.
 */
export interface SubscriptionItem extends Base {
  kind: "subscription";
  reason: "price" | "new" | "quiet";
  price?: { fromCents: number; toCents: number; date: string };
  since?: string;
  seriesId: string;
  subject: string;
  merchant: string;
  monthlyCents: number;
  lastDate: string;
}

/**
 * Whether the household has a home loan, asked while Asuminen shows none and nothing says they rent (core `buildHousing`'s
 * `ask`). Answered by adding the loan (Lisää asuntolaina) or with the mark `question:mortgage` (PUT /api/marks), the
 * subject the first page's card stored before the question moved here, so an old answer still counts.
 */
interface MortgageItem extends Base {
  kind: "mortgage";
}

/**
 * An account whose rows do not add up to the bank's balances (`reconcile`, core): the newest stretch between two
 * balances, the bank's change over it and the rows' sum. `cents` is what they differ by. It goes when the rows add up
 * again (a fetch, a file from the bank); there is no mark that hides it.
 */
interface BalanceItem extends Base {
  kind: "balance";
  accountId: string;
  accountName: string;
  fromDay: string;
  toDay: string;
  bankCents: number;
  rowsCents: number;
}

/**
 * A card of the member's own that has no balance: Käytettävissä palkkapäivään takes every card's debt off and says
 * nothing while one is not known (core `aheadBasis`), so the card is asked for here. `cents` is the money that moved on
 * the card in the last 365 days. It goes when the card has a balance (a fetch, or the balance of an imported account).
 * `currency` is set when the card's balance is in another currency: the app counts in euros only, so the figure stays
 * unsaid for as long as that card is in view, and the item says so instead.
 */
interface CardBalanceItem extends Base {
  kind: "card_balance";
  accountId: string;
  accountName: string;
  currency?: string;
}

/**
 * Money a connected card sent to somewhere no connected account explains ("Siirto kortilta ... Revolut"), which a rule
 * took for a move to the household's own account: one item for each card and payee, `cents` the money of the last 365
 * days. The answer is a rule for the payee (POST /api/rules), the category Omat siirrot or a spending category; a rule
 * of the household on the payee closes the item.
 */
interface MovedOffItem extends Base {
  kind: "moved_off";
  accountId: string;
  accountName: string;
  merchant: string;
  count: number;
  lastDate: string;
  picks: string[];
}

/**
 * A bank consent that ended or ends within core's `WARN_DAYS` (`dueConsents`): connect the bank again (POST
 * /api/connections/start). `daysLeft` is null for one that ended. `cents` is the money that moved on its accounts in the
 * last 365 days, which is what the app stops seeing.
 */
interface ConsentItem extends Base {
  kind: "consent";
  connection: string;
  institution: string;
  daysLeft: number | null;
  accounts: string[];
}

/**
 * A bill or subscription whose charge did not come (core `missedOn`): `dueDate` is the day it was expected and `cents`
 * its usual charge. It goes when the charge comes, when the series is marked Lopetettu (mark `cancelled` on `subject`)
 * or when Tulee vielä is said for this due day (mark `in_use` on `comingSubject`, core `billDueSubject`).
 */
interface BillItem extends Base {
  kind: "bill";
  seriesId: string;
  subject: string;
  comingSubject: string;
  merchant: string;
  dueDate: string;
}

/**
 * A row of Muut menot or Muut tulot with no payee name, so no payee's question covers it and no rule can: a category
 * for the one row (PATCH /api/transactions/:id). `picks` as a payee's, with no guess.
 */
interface RowItem extends Base {
  kind: "row";
  rowId: string;
  side: "out" | "in";
  date: string;
  picks: string[];
}

/**
 * A question of an extension (extensions.ts `reviewQuestions`): `type` is the extension's own name for the kind of
 * question. Each choice names its own answer route under /api, which the page calls as it is, or a page it links to.
 */
interface ExtensionItem extends Base, Omit<ExtensionQuestion, "id" | "cents"> {
  kind: "extension";
}

/**
 * A member whose temporary password has stood over a week (`temporaryIsLong`), asked of the admins: the password is changed
 * or the account removed in Asetukset > Jäsenet, and the item goes with it.
 */
interface TemporaryPasswordItem extends Base {
  kind: "temporary_password";
  userId: string;
  name: string;
}

/** `small`: money rides on the item but under `SMALL_QUESTION_CENTS`, so it comes after the others and the header's mark and the page's count leave it out. */
export type ReviewItem = (PayeeItem | PayerItem | LoanTermsListItem | SplitItem | SubscriptionItem | MortgageItem | LoanDriftItem | MoneyBackItem | BalanceItem | CardBalanceItem | MovedOffItem | ConsentItem | FetchItem | SyncFailingItem | SetupItem | BillItem | RowItem | UnresolvedItem | ExtensionItem | TemporaryPasswordItem) & { small?: true };

/** An item as a source gives it: the ids of its rows, which the queue turns into rows. */
/** `whole`: the rows are shown as the bank charged them, the basis of the item's figure (a loan's payment), also where the view counts them at a part. */
export type Sourced = ReviewItem & { rowIds?: readonly string[]; whole?: true };

/** One source of questions. An extension adds its own to `SOURCES`. `own` is what the queue read of the member's own view, once for all sources. */
export type Source = (s: Services, userId: string, own: OwnView) => Promise<Sourced[]>;
