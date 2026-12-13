import type { ReconcileResult } from "./reconcile.ts";

/** ISO date, YYYY-MM-DD. */
export type IsoDate = string;

/** loan: a mortgage or loan account; its own rows are bookkeeping, the payments from checking are the debt service. */
export const ACCOUNT_TYPES = ["checking", "savings", "credit_card", "loan", "other"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export interface Account {
  id: string;
  /** What the household sees: the user's own name for the account when they gave one. */
  name: string;
  /** The bank's own name for the account. A credit card is matched to its bills by this name, so renaming it changes nothing. */
  bankName?: string;
  /** The bank the account's connection was made with ("Nordea"), on an account that came through one. A card has no IBAN to tell it. */
  bank?: string | null;
  /** The holder or holders of the account as the bank gives them ("A, B"). Null: not read yet. "": read, and the bank gave none. */
  holder?: string | null;
  iban: string | null;
  currency: string;
  type: AccountType;
  /** The bank's latest balance, where the caller has it (either sign for a loan account): a loan payment account is told by it (loan-payment.ts). */
  balanceCents?: number | null;
}

/**
 * How much of an account's every cent is one user's: the range `from`..`to` of the users' weights, which add up to
 * `of`. `partOf` works it out and `partCents` cuts an amount by it (account-use.ts). All of an account is 0, 1, 1
 * and none of it 0, 0, 1.
 */
export interface Part {
  from: number;
  to: number;
  of: number;
  /** "unknown": the account has more users than one and nobody has said its split, so the part is the whole (ADR 0017). */
  split?: "unknown";
}

/** One user of an account. `userId` null: the holders who are no user of this instance, together. Only the ratio of the weights counts. */
export interface AccountUser {
  userId: string | null;
  /** What a member is shown: a display name, and for the user with no id the bank's holder names or "Muu tilinomistaja". */
  label: string;
  weight: number;
}

/**
 * Who of the household uses an account, in the order of the parts: by user id, the user with no id last.
 * said: the household said so. bank: the bank's holder names tell. owner: nothing tells, so whoever linked it.
 */
export interface AccountUse {
  users: AccountUser[];
  source: "said" | "bank" | "owner";
  /** "unknown": derived from who holds or linked the account, so the weights say who sees it and never its split (ADR 0017). Left out, a member said it. */
  split?: "unknown";
  /** "source": the rows of the account are cut by who paid them, not by the weights. Left out, the weights decide. */
  mode?: "source";
}

/**
 * The viewer's own cents of one row, signed like the row: what `applyUse` counts of it when it is handed one. `openCents`
 * is the part of them that is not settled yet, `transfer` whether the viewer's cents are money between their own pockets.
 */
export interface RowShare {
  cents: number;
  openCents: number;
  transfer: boolean;
}

export type TransactionStatus = "booked" | "pending";

/**
 * A transaction as delivered by a bank provider, before enrichment.
 * Amounts are integer cents: negative = money out, positive = money in.
 */
export interface RawTransaction {
  /** Provider's own stable id when it has one (entry_reference etc). */
  externalId: string | null;
  bookingDate: IsoDate;
  valueDate: IsoDate | null;
  amountCents: number;
  currency: string;
  status: TransactionStatus;
  counterparty: string | null;
  counterpartyIban: string | null;
  /** Original wording for the identity of a row without an id, when a reader improves its description. Never displayed. */
  identityDescription?: string;
  /** A former single-string reading of a bank list, for matching only. Does not determine a new row's id. */
  alternateDescription?: string;
  description: string | null;
  reference: string | null;
  mcc: string | null;
  /** The bank's own code for the kind of transaction, when it sends one: ISO 20022 domain, family and sub-family ("PMNT-CCRD-POSD"). */
  bankTxnCode?: string | null;
  /** The day of the purchase or the order, when the source tells it apart from the booking day. */
  purchaseDate?: IsoDate | null;
  /** The account's balance after this row, as the source's own running balance says it, in cents. */
  balanceAfterCents?: number | null;
  /** The source's own words for the kind of row ("e-lasku", "Itsepalvelu", "Korttiosto"), as sent. */
  bankType?: string | null;
  /** The last four digits of the card that paid, when the row of an account names the card. */
  payingCard?: string | null;
  /** The payee's (or payer's) business id (Y-tunnus) as the bank gave it, when it has the shape and check digit of one (`businessIdOf`). */
  counterpartyBusinessId?: string | null;
  raw?: unknown;
}

/**
 * Where a category came from: the user by hand, a rule, the card's MCC, the
 * same merchant's other rows, the trade register, nothing (default),
 * transfer detection, a payment it cancels (match: a refund, money paid back), or the household's word about the
 * payer (payer: a role, see payer-role.ts), or the app's best guess from the shape of the row alone (guess: a web
 * purchase nothing names, see merchant-knowledge.ts), or the category the row's sum, payment kind and day make most likely
 * when nothing recognised it (fallback: counts as its category in every figure, but is no recognition, see fallback-guess.ts).
 */
export const CATEGORY_SOURCES = ["user", "rule", "mcc", "merchant", "industry", "default", "transfer", "match", "payer", "guess", "fallback"] as const;
export type CategorySource = (typeof CATEGORY_SOURCES)[number];

/** What money from a payer is: a share of the common costs, a sale, the member's own money, a member of the household (money both ways), a gift, or pay or a benefit. */
export type PayerRole = "cost_share" | "sales" | "own_money" | "household" | "gift" | "pay";

/** One answer about a payer, as the server reads it from the store: a member's own, or the household's default (userId null). */
export interface PayerRoleRow {
  scope: "member" | "household";
  userId: string | null;
  /** `iban:<IBAN>` or `name:<sorted folded words>`, see `payerKeyOf`. */
  counterpartyKey: string;
  role: PayerRole;
}

/** The roles of one member's run: the member's own rows and the household's (every member's rows may be in `roles`). */
export interface PayerInput {
  memberId: string;
  roles: readonly PayerRoleRow[];
}

/** A stored, enriched transaction. */
export interface Transaction {
  id: string;
  accountId: string;
  bookingDate: IsoDate;
  amountCents: number;
  currency: string;
  status: TransactionStatus;
  counterparty: string | null;
  counterpartyIban: string | null;
  description: string | null;
  mcc: string | null;
  /** The bank's own code for the kind of transaction, as on the raw row ("PMNT-CCRD-POSD"). The rules read it where no wording decides. */
  bankTxnCode?: string | null;
  /** The day of the purchase when the bank tells it apart from the booking day; read it through `purchaseDay`. */
  purchaseDate?: IsoDate | null;
  /** The bank's own words for the kind of row, as sent ("e-lasku", "Itsepalvelu"); `bankRowKind` reads them. */
  bankType?: string | null;
  /** The last four digits of the card that paid a row of an account. */
  payingCard?: string | null;
  /** The counterpart's business id (Y-tunnus) as the bank gave it (`businessIdOf`, stored as `counterparty_business_id`): the row pays or is paid by a business. */
  counterpartyBusinessId?: string | null;
  /** The payment's reference number as the bank gave it: null or empty is a payment with none. A row built without the field (the kit, the demo) says nothing either way. */
  reference?: string | null;
  merchant: string;
  category: string;
  categorySource: CategorySource;
  isTransfer: boolean;
  /** The connector or import the row came from, when the caller has it. Layouts of one source differ, sources differ more. */
  source?: string;
  /**
   * The bank's amount, on a row cut to the viewer's part of a joint account: `amountCents` is the part then. Left out,
   * the row is whole. `applyUse` fills it, for the rows of a member's own view. Read it through `billCents`.
   */
  wholeCents?: number;
  /** The part of `amountCents` that is not settled yet, on a row cut to the viewer's own cents. Left out, nothing is open. */
  openCents?: number;
}

/** merchant_exact: the whole merchant name, so "Matti Meikäläinen" does not catch "Mobilepay Matti Meikäläinen". */
export type RuleField = "merchant" | "merchant_exact" | "description" | "counterparty" | "any";

export interface CategoryRule {
  id?: number;
  field: RuleField;
  /**
   * Plain words matched as whole words, case-insensitive. "|" separates
   * alternatives and a trailing "*" matches the start of a word. A merchant_exact
   * rule compares the whole name. Old rules may hold a /regex/ made of words only.
   */
  pattern: string;
  category: string;
  /** Lower runs first. User rules default to 10, built-in rules use 100+. */
  priority: number;
}

/** An account and the balance it was last given, as the balance and buffer reports and the overview read it. */
export interface BalanceInput {
  id: string;
  name: string;
  type: AccountType;
  balanceCents: number | null;
  /**
   * The balance of an account that is not in euros, as the bank told it in `currency`. Left out for an account in euros.
   * Such an account has `balanceCents` null: no euro figure, no walk and no total holds it.
   */
  foreign?: { currency: string; cents: number };
  /** The owner's name when the account is shared with the viewer, null for the viewer's own. */
  ownerName: string | null;
  /** The local day the balance was given (YYYY-MM-DD, in the app's time zone), null when unknown. */
  balanceAt: string | null;
  /** A joint account both partners linked: the household view keeps it once and never splits it to a person. */
  joint?: boolean;
  /** The bank of the account's connection as the app shows it ("Nordea"). Null for an account shared with the viewer, as the account lists leave it out. */
  bank?: string | null;
  /** A card's last four digits as the bank gave them ("•••• 1234"). Never built from an account number. */
  cardMask?: string | null;
  /** The limit of a card or credit line as the bank gave it, in cents. */
  creditLimitCents?: number | null;
  /** A card paid by a booked transfer the card has not booked yet (`cardsInFlight`): `balanceCents` is already the bank's balance plus the payment, and the walk holds the payment back before `date`. */
  inFlight?: { date: IsoDate; cents: number };
  /** A loan payment account (Lainanhoitotili, loan-payment.ts): typed loan, but it holds no debt and no loan reads it as one. */
  loanPayment?: true;
  /** Who uses the account: the server fills it with the balances of a view, in both views. Left out, nothing is known of its use. */
  use?: AccountUse;
  /** The viewer's part of the account, set in the own view only: the household view counts every account whole. Left out, the account counts whole. */
  part?: Part;
  /** The account's rows are cut by who paid them: its balance in the own view is not cut by `part`. Left out, the weights decide. */
  traced?: true;
  /** What the bank's balances prove of the account's rows (`reconcile`): the server fills it when it has the answer. Left out, nothing is said of the proof. */
  proof?: Pick<ReconcileResult, "status" | "reason">;
}

/** What the user said about a subscription or an alert: still in use, cancelled, or not to be shown again. */
export type MarkKind = "in_use" | "cancelled" | "dismissed";

/**
 * A mark on a subject: `series:<key>` for one subscription (`seriesMarkSubject`), `alert:<id>`, or `merchant:<name>`
 * for a mark stored before marks named a series, which covers every series of the merchant.
 */
export interface UserMark {
  subject: string;
  mark: MarkKind;
  /** ISO timestamp. */
  markedAt: string;
}

/** How often a bill the user typed in comes back. */
export type ExpectedCadence = "once" | "quarterly" | "semiannual" | "yearly";

/** A bill the user typed in because the bank history cannot know it yet (insurance, tax, a service). */
export interface ExpectedBill {
  id: string;
  name: string;
  /** What it costs, positive. */
  amountCents: number;
  /** The first due date; later ones follow the cadence. */
  dueDate: IsoDate;
  cadence: ExpectedCadence;
  /** A category id, or null when the user gave none. */
  category: string | null;
  /** The payment reference the bill's barcode or invoice gives; absent or null is a bill with none. */
  reference?: string | null;
  /** The payee's account the bill names; absent or null is a bill with none. */
  payeeIban?: string | null;
}

/** What kind of debt a loan is. The user picks it and no figure depends on it. */
export const LOAN_KINDS = ["mortgage", "consumer", "car", "student", "credit_line", "card", "instalment", "other"] as const;
export type LoanKind = (typeof LOAN_KINDS)[number];

/** A card or a credit line: drawn and paid as its holder likes, so it has a limit and no repayment plan. */
export const isRevolving = (kind: LoanKind): boolean => kind === "card" || kind === "credit_line";

/** The longest gap between two payments a loan can name, in months: a payment once a year. */
export const MAX_LOAN_INTERVAL_MONTHS = 12;

/**
 * How a loan is paid back. annuity and fixed_instalment: the payment holds the interest. equal_principal: the payment
 * is the amortisation and the interest comes on top. bullet: all of it on the last due date.
 */
export const LOAN_REPAYMENTS = ["annuity", "equal_principal", "fixed_instalment", "bullet"] as const;
type LoanRepayment = (typeof LOAN_REPAYMENTS)[number];

/** The rate a loan follows (Optimoi's loan rate input). Here, not in the optimise folder, so the base types import nothing back. */
export type LoanReference = "euribor_12" | "euribor_6" | "euribor_3" | "fixed";

/** The reference rates a loan can name: the ids the Optimoi `loan_rate` input offers. */
export const LOAN_REFERENCES = ["euribor_12", "euribor_6", "euribor_3", "fixed"] as const satisfies readonly LoanReference[];

/** The rate a loan pays from a day on, in thousandths of a percent (3978 is 3,978 %). Oldest first. */
export type RatePath = readonly (readonly [IsoDate, number])[];

/**
 * The published fixings of the reference rates, each reference's oldest first: the day and the rate in thousandths of a
 * percent as published (3328 is 3,328 %), negative where it was. `loansOf` turns them into each loan's `ratePath`.
 */
export type Fixings = Readonly<Partial<Record<Exclude<LoanReference, "fixed">, RatePath>>>;

/** What a document stated of one payment: its split into repayment, interest and fees, in cents, none below zero. */
export interface PaymentParts {
  dueDate: IsoDate;
  principalCents: number;
  interestCents: number;
  feeCents: number;
}

/**
 * A loan the user typed in, pasted or read from a picture, and confirmed: the bank connection shows payment accounts
 * only. Money is what is owed, positive, in cents. Rates are hundredths of a percent (325 is 3,25 %). A field the
 * source did not give is null, and a figure that needs it is left untold (`loans.ts`).
 */
export interface Loan {
  id: string;
  /**
   * The display name of the member who typed the loan in, on a loan a view holds for another member (the server's
   * `loansInView`). Left out on the viewer's own, and never stored: a loan with it is not the viewer's to change.
   */
  typedBy?: string;
  /** What the user calls it. */
  name: string;
  /** Who lent. */
  lender: string | null;
  kind: LoanKind;
  /** The amount granted. */
  grantedCents: number | null;
  /** What is owed on `balanceDate`. */
  balanceCents: number;
  balanceDate: IsoDate;
  /** The whole rate a year, reference and margin together. */
  rateBp: number | null;
  reference: LoanReference | null;
  marginBp: number | null;
  repayment: LoanRepayment | null;
  /** Months between payments. */
  intervalMonths: number | null;
  /**
   * What is paid each interval. With annuity and fixed_instalment the whole payment, interest in it. With
   * equal_principal the amortisation alone: the interest comes on top and shrinks with the loan. A bullet has none.
   */
  paymentCents: number | null;
  /** The last due date: whatever is left falls due then. */
  endDate: IsoDate | null;
  /** The limit of a credit line or card. */
  limitCents: number | null;
  /** The debt series its payments belong to, null until linked. */
  seriesKey: string | null;
  /**
   * The connected card or loan account that is this same debt, once the household has said so. Left out or null means
   * none, so a loan built by hand still compiles and a loan without a link reads as it did before the field.
   */
  accountId?: string | null;
  /**
   * The day the household's typed balance is from, on a loan whose `balanceCents` and `balanceDate` were moved forward
   * over its booked payments (`trackedInputs`). Set there and never stored or sent back; left out on a loan as typed.
   */
  trackedFrom?: IsoDate;
  /**
   * The day the bank sets the rate again, as the user typed it. Left out or null means none typed. No figure of the
   * loan depends on it, and a day that has passed is kept: the rate has been reviewed since.
   */
  rateReviewDate?: IsoDate | null;
  /**
   * A step in the typed rate: from `rateStepDate` on the loan pays `rateStepBp` a year, in place of `rateBp` (a
   * promotional rate that ends). Both are set, or both are left out or null. The step is the whole rate, so a loan on a
   * euribor has none (`ratePathOf`).
   */
  rateStepDate?: IsoDate | null;
  rateStepBp?: number | null;
  /**
   * The fee each payment carries, as the household typed it for a plan whose fee nothing else tells. 0 is told: no fee.
   * Left out or null means none typed. A fee a document stated (`paymentParts`) comes first; one the rows measure comes after this one.
   */
  paymentFeeCents?: number | null;
  /**
   * The payments whose split a document stated. The newest one's fee is the fee of every payment to come
   * (`loan-schedule.ts`). Left out means none.
   */
  paymentParts?: readonly PaymentParts[];
  /**
   * The rate from each review day on, set by `loansOf` from the fixings (`ratePathOf`) and never stored or sent. Left out
   * means the typed `rateBp` holds on every day.
   */
  ratePath?: RatePath;
  /** The first review day that counts the newest fixing again, set with `ratePath`. */
  rateFlatFrom?: IsoDate | null;
}

/**
 * What the user typed in, next to the bank history: marks, expected bills and loans. The server reads them per request
 * and hands them to core, so they are not part of the cached analysis context and a change needs no data version bump.
 * The one exception is a home loan's series key: the categories of its rows follow it, so such a change reprocesses.
 */
export interface UserInputs {
  marks: readonly UserMark[];
  expectedBills: readonly ExpectedBill[];
  /** Left out means none, so a caller that builds its inputs by hand still compiles. Read with `loansOf` (`loans.ts`). */
  loans?: readonly Loan[];
  /** The published reference rates, read per request like the loans. Left out means none: every loan counts at its typed rate. */
  fixings?: Fixings;
  /** The member's payer roles. Left out, no payer is asked about; given (even empty), the steady ones are. */
  payers?: PayerInput;
}

export const NO_INPUTS: UserInputs = { marks: [], expectedBills: [], loans: [] };

/** One row of the Laskelma table. Every number of a finding's title is in one of these (rule 5). */
export interface CalcLine {
  label: string;
  /** Formatted for the page: "1 234 €", "3,5 c/kWh", "12.3.2026". */
  value: string;
  /** A one-off taken out of the level, shown struck through. */
  struck?: boolean;
}

/**
 * The expiry class of a row: rates, CPI and energy prices age in 6 months from `asOf`; price lists, surveys and
 * sample offers in 12; a law at its `validTo`, else 12 months after it was verified.
 */
export type FactKind = "rate" | "cpi" | "energy" | "price_list" | "survey" | "sample" | "law";

export type FactStatus = "valid" | "proposed" | "repealed";

export interface Fact {
  /** Several rows may share an id with different validity (a fee before and after a change). */
  id: string;
  /** Finnish, as a calc line shows it. */
  label: string;
  /** English, set on every row an area shows in a calc line (not on the CPI classes, which none does). */
  labelEn?: string;
  value: number;
  /** "%", "c/kWh", "snt" (money facts are in cents), "€/kk" in a value cell only. */
  unit: string;
  kind: FactKind;
  status: FactStatus;
  validFrom: IsoDate;
  validTo?: IsoDate;
  /** The month a statistic measures (CPI of 2026-08); `asOf` is then the release the series was read from. */
  period?: string;
  /** The date the figure describes. */
  asOf: IsoDate;
  /** The day the row stops being used; the rule it follows is `factExpiry` in the facts test, which checks every row. */
  expires: IsoDate;
  source: { title: string; url: string };
  /** The day a worker opened `source.url` and read the figure there. */
  verifiedAt: IsoDate;
}
