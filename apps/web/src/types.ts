/** Shapes of the server's JSON responses. Domain types come from @banking/core. */
import type { BankFreshness, HealthRun, Fixings, Language, Loan, AccountType, AccountUse, ReconcileResult, Category, CategoryRule, DashboardAnswer, ReconcileVerdict, LoanProposal, OwnAccountElsewhere, RoundConsent, RoundView, Part, RecurringSeries, ReportsData, Transaction } from "@banking/core";

export type { AccountType, Category, CategoryRule, ReportsData };
/** What `GET /api/dashboard` sends, with the verdicts and the joint pools the server adds. */
export type DashboardData = DashboardAnswer;

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: "admin" | "member";
  mustChangePassword: boolean;
  language: Language;
  /** Only in the member list of an admin. */
  hasFactor?: boolean;
  /** Only in the member list of an admin: the temporary password was set over a week ago. */
  temporaryLong?: boolean;
  createdAt: string;
}

export interface Account {
  id: string;
  userId: string;
  /** What the household sees: the user's own name when there is one, else the bank's. */
  name: string;
  /** The bank's own name for the account (its product name when it gives one). */
  bankName: string;
  /** The name the user gave in Asetukset > Tilit; a link or a sync never replaces it. */
  customName: string | null;
  /** Who holds the account, as the bank gives it ("A, B"). */
  holder: string | null;
  /** A loan payment account (Lainanhoitotili): typed loan by the bank, carrying a loan's instalments, owing nothing itself. */
  loanPayment?: true;
  /** A card's last four digits ("•••• 1234"). */
  cardMask: string | null;
  /** The last four of the card mask or the IBAN (core `accountDigits`), what a row of Tapahtumat shows; null when the bank sent fewer. */
  digits?: string | null;
  creditLimitCents: number | null;
  /** The bank's type code (CACC, CARD, LOAN, SVGS ...) as sent; "" when it sent none, null when not asked yet. */
  bankTypeCode?: string | null;
  /** The bank's product name as sent. */
  bankProduct?: string | null;
  /** Who set `type`: the user here, or the app from what the bank sent. */
  typeSource?: "bank" | "user" | null;
  iban: string | null;
  currency: string;
  type: AccountType;
  provider: string;
  connectionId: string | null;
  balanceCents: number | null;
  balanceAt: string | null;
  lastSyncedAt: string | null;
  /** What the last fetch of the user's own account ran into; a shared account has none. */
  problem?: { kind: "not_linked" | "action_required" | "failed"; message: string } | null;
  /** The rows of the last fetch of the user's own account that are not among the stored ones, by reason (unreadable, or the same payment stored from another source); null when every row was stored. */
  refused?: Partial<Record<"status" | "amount" | "date" | "twin", number>> | null;
  /** Who uses the account. /api/meta always tells it; a page reads a missing one as nothing to say. */
  use?: AccountUse;
  /** The viewer's part of it (their own accounts and those shared with them). */
  part?: Part;
  /** The account is cut by who paid it: it has a money trace (a joint account with a split row). */
  traced?: boolean;
  /** Who set the split by who paid, and when. */
  split?: { by: "app" | "user"; at: string };
  /** Only to the member who linked the account: the payers no member has answered for, largest first. */
  questions?: AccountQuestion[];
  /** The answers given, with the label of what they answer. */
  answers?: AccountAnswer[];
  /** The cards the bank names on the account's rows (last four digits), newest first; absent when it names none. */
  payingCards?: { card: string; rows: number; firstDay: string; lastDay: string }[];
  /** Whether the bank's balances are the sum of the rows; null for a card, a loan and another currency. */
  reconcile?: ReconcileResult | null;
  /** The split of the payments to the account when it differs from the weights, in whole percents. */
  offer?: { userId: string | null; percent: number }[];
}

/** A payer of a joint account, or its opening, that nobody has said whose money was. `label` of the opening is its day. */
export interface AccountQuestion {
  kind: "in" | "opening";
  key: string;
  label: string;
  openCents: number;
}

/** An answer: `owner` is `u:<id>` (`u:` for the holders who are no member), `all` or `none`. */
interface AccountAnswer {
  kind: "in" | "opening";
  key: string;
  label: string;
  owner: string;
}

export interface SharedAccount extends Account {
  ownerName: string;
}

export interface Connection {
  id: string;
  institution: string;
  status: "active" | "expired" | "revoked";
  /** active, lapsed (its date passed), broken (closed before its date), removed (services/accounts.ts) */
  state: "active" | "lapsed" | "broken" | "removed";
  /** Owns no account: the settings do not list it and it has no notice. */
  history: boolean;
  /** Not active, and a newer consent of the same bank is: its accounts did not come with the new consent. */
  replaced: boolean;
  validUntil: string | null;
  createdAt: string;
  lastSyncedAt: string | null;
  /** Days to the end date of an active consent, else null. */
  daysLeft: number | null;
  /** The bank's consent ended (lapsed or broken): Yhdistä uudelleen starts a new one. */
  needsRenewal: boolean;
}

/** What the app has seen of one bank (GET /api/admin/bank-app/capabilities). */
export interface BankCapability {
  bankId: string;
  consentDays: number | null;
  requiredPsuHeaders: string[] | null;
  psuTypes: string[] | null;
  cardAccounts: boolean;
  pending: boolean;
  balanceTypes: string[];
  historyDays: number | null;
}

export interface SyncRun {
  id: number;
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "partial" | "failed";
  fetched: number;
  inserted: number;
  message: string | null;
}

export interface Meta {
  today: string;
  /** The month Yhteenveto opens on without a period in the address: the last one until the running month's pay has come (core `openingMonth`). */
  opening: "month" | "last-month";
  /** The day the period presets count from: today, or the end of the newest row's month when the data stops before the running month (core `periodAnchor`). */
  anchor: string;
  user: User;
  categories: (Category & { groupName?: string })[];
  kinds: Record<string, string>;
  accounts: Account[];
  sharedAccounts: SharedAccount[];
  /** The viewer's own accounts that no connection holds, seen as the other end of repeated transfers (core `ownAccountsElsewhere`). */
  ownElsewhere?: OwnAccountElsewhere[];
  /** Another member has linked accounts: the start page then offers no example data. */
  householdHasAccounts: boolean;
  members: { id: string; displayName: string }[];
  shares: { accountId: string; userId: string }[];
  connections: Connection[];
  /** The consents to renew now and the round begun over them, else null (core `consent-round.ts`). */
  renewal: { due: RoundConsent[]; round: RoundView | null };
  lastSync: SyncRun | null;
  /** The two newest finished fetches, newest first (core `connectionHealth`). */
  lastRuns: HealthRun[];
  /** Lines the add-on modules put at the top of the page, each linking to a page of the app. */
  attention: { id: string; text: string; href: string; progress?: boolean }[];
  /** How old the bank figures are, by the oldest connected account (core `bank-freshness.ts`); null when no account has been fetched. */
  freshness: BankFreshness | null;
  /** The version of the data this user sees. The cache of answers (hooks.ts `useApi`) is dropped when it moves. */
  dataVersion: string;
  bank: {
    /** A bank can be connected: an app is set up and the household's app is not known to be inactive. */
    configured: boolean;
    /** The household's app is set up but its last test found it not active yet (no member key of one's own). */
    inactive?: boolean;
    source: "user" | "instance" | null;
    /** Banks the server offers: its registry, narrowed to what the household's Enable Banking application lists. */
    banks: BankOption[];
    redirectUrl: string;
    /** The pages beside the return page that Enable Banking's registration form asks for. */
    privacyUrl: string;
    termsUrl: string;
    /** own: https callback; relay: the project return page; paste: the user pastes the address of the error page. */
    redirectMode: "own" | "relay" | "paste";
    canStoreOwnKeys: boolean;
  };
  sync: { hours: number[] };
  /** Server release; `build` changes with every upgrade. */
  version: { app: string; build: string };
  /** False until an admin has finished or skipped the setup wizard. */
  setupDone: boolean;
}

export interface BankOption {
  id: string;
  name: string;
  country: string;
  /** The server serves this bank's logo at /api/bank/logos/<id>. Only `bankLogo` (banks.ts) builds that address. */
  logo?: boolean;
}

// ── instance setup (admin) ──

export interface InstanceSettings {
  appBaseUrl: string;
  timezone: string;
  syncHours: number[];
  historyDays: number;
  industryLookup: boolean;
  setupDone: boolean;
}

interface BankAppStatus {
  source: "web" | "env" | null;
  appId: string | null;
  savedAt: string | null;
  pendingSince: string | null;
  hasCertificate: boolean;
  canStoreKeys: boolean;
  redirectUrl: string;
  redirectMode: "own" | "relay" | "paste";
  relayUrl: string;
  privacyUrl: string;
  termsUrl: string;
  /** The sentence to show while the last test found the application not active yet; null otherwise. */
  inactiveMessage: string | null;
}

export interface InstanceState {
  settings: InstanceSettings;
  bankApp: BankAppStatus;
  secret: { available: boolean };
  /** The names of ALLOWED_HOSTS the app also opens by. */
  otherNames?: string[];
  /** A Windows install: the page names its files, not those of a Docker install. */
  windows?: boolean;
  /** Outcome of the Enable Banking test after saving or "Testaa yhteys". */
  result?: { verified: boolean; message: string };
}

export interface TransactionItem extends Transaction {
  valueDate: string | null;
  /** The account's balance after the row, from a bank that keeps a running balance. */
  balanceAfterCents?: number | null;
  /** What a card row's text says of itself: the country (ISO alpha-3, and alpha-2 as `region` where known) of a purchase away from the card's home, and the sum in the currency it was paid in. */
  cardRow?: { country?: string; region?: string; original?: { currency: string; amount: number } };
  reference: string | null;
  source: string;
  /** false for rows of an account another member shared (read-only). */
  own: boolean;
  /** The colour the row's category has on every page (1 to 6, the series of tokens.css; core `categoryTints`); null for a category outside the six largest. */
  tint: number | null;
  /** The viewer's own note on the row; left out when there is none. */
  note?: string;
  /** The parts the household split the row into (ADR 0032), as they count; left out for a row read whole. */
  split?: { amountCents: number; category: string }[];
  /** The trade register entry the category came from (categorySource "industry"). */
  industry?: { companyName: string | null; businessId: string | null; label: string | null };
  /** The viewer's own rule the category came from (categorySource "rule"); left out when a rule of the app gave it. */
  ownRule?: Pick<CategoryRule, "field" | "pattern">;
  /** The words of the row's text that made a rule of the app give the category (categorySource "rule", no own rule); left out when that rule reads no word. */
  builtinWord?: string;
}

export type Recurring = Omit<RecurringSeries, "transactionIds">;

/** What `GET /api/loans` sends: the saved loans and the published fixings their rate paths are counted from (`loansOf`). */
export interface LoansAnswer {
  loans: Loan[];
  fixings: Fixings;
}

/** What `GET /api/loans/proposals` tells of a proposed loan: no row ids, account or payment reference. */
export type LoanProposalRow = Pick<LoanProposal, "key" | "payee" | "paymentCents" | "months" | "firstDate" | "lastDate" | "kind">;

/** own = my accounts; household = mine + accounts shared with me. */
export type Scope = "own" | "household";

/** What a hand-made category change took over, as the server returns it and `POST /api/transactions/:id/undo-category` takes it back. */
export interface CategoryUndo {
  category: string | null;
  rule?: { field: "merchant" | "merchant_exact"; category: string; priority: number }[];
}

/** The tick beside an account's balance. */
export type ReconcileState = ReconcileVerdict;
